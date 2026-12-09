import { useState, useEffect, useMemo, useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import { usePrintScope, triggerScopedPrint } from '@/utils/printTarget';
import {
  X,
  Clock,
  Printer,
  FileSpreadsheet,
  Layers,
  TrendingUp,
  AlertTriangle,
  RefreshCw,
  Search,
  ExternalLink,
  Sparkles,
  Boxes,
  Factory,
  ShoppingCart,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Check
} from 'lucide-react';
import * as XLSX from 'xlsx';

const INVOICE_DOC_TYPES = new Set(['INVOICE', 'TAX INVOICE', 'TAX_INVOICE', 'POS']);

const isConvertedInvoiceSale = (sale) => {
  if (!sale) return false;
  const docType = String(sale.docType || '').trim().toUpperCase();
  const status = String(sale.status || '').trim().toUpperCase();
  if (status === 'CANCELLED' || status === 'DRAFT') return false;
  return INVOICE_DOC_TYPES.has(docType);
};

const formatShortName = (name, maxChars = 8, fallback = 'Unknown') => {
  const raw = String(name || fallback).trim();
  if (raw.length <= maxChars) return raw;
  return `${raw.slice(0, maxChars)}...`;
};

const sortTableRows = (rows, sortState, accessors) => {
  if (!sortState?.key || !accessors?.[sortState.key]) return rows;
  const getter = accessors[sortState.key];
  const dir = sortState.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = getter(a);
    const vb = getter(b);
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    if (va instanceof Date || vb instanceof Date) {
      return ((new Date(va).getTime() || 0) - (new Date(vb).getTime() || 0)) * dir;
    }
    if (typeof va === 'number' && typeof vb === 'number') {
      return (va - vb) * dir;
    }
    return String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' }) * dir;
  });
};

const nextSortState = (prev, key, defaultDir = 'asc') => {
  if (prev?.key === key) {
    return { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' };
  }
  return { key, dir: defaultDir };
};

const matchesSearchQuery = (query, fields) => {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => String(f ?? '').toLowerCase().includes(q));
};

function SortableTh({ label, sortKey, sortState, onSort, defaultDir = 'asc', align = 'left', className = '' }) {
  const isActive = sortState?.key === sortKey;
  const Icon = !isActive ? ArrowUpDown : sortState.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      onClick={() => onSort(sortKey, defaultDir)}
      className={`py-1.5 px-2 select-none cursor-pointer transition-colors group whitespace-nowrap ${
        isActive
          ? 'text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/60'
          : 'hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100/80 dark:hover:bg-slate-900'
      } ${align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'} ${className}`}
      title={`Sort by ${label}`}
    >
      <span className={`inline-flex items-center gap-1 ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        <span>{label}</span>
        <Icon className={`w-2.5 h-2.5 shrink-0 transition-opacity ${isActive ? 'opacity-100 text-indigo-600 dark:text-indigo-400' : 'opacity-35 group-hover:opacity-80'}`} />
      </span>
    </th>
  );
}

function PanelSearchInput({ value, onChange, placeholder = 'Search...', accentClass = 'focus-within:border-indigo-400' }) {
  return (
    <div className={`flex items-center gap-1 bg-white/95 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-0.5 text-[10px] transition-colors shadow-2xs w-36 sm:w-44 ${accentClass}`}>
      <Search className="w-2.5 h-2.5 text-slate-400 shrink-0" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full bg-transparent outline-none text-slate-800 dark:text-slate-100 placeholder:text-slate-400 text-[10px]"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          title="Clear filter"
        >
          <X className="w-2.5 h-2.5" />
        </button>
      )}
    </div>
  );
}

export default function RMStockQueryModal({
  materialId,
  isOpen,
  onClose,
  onOpenHistory,
  onSelectMaterial,
  allMaterials = []
}) {
  const [switchedSelection, setSwitchedSelection] = useState(null);
  const selectedId = (switchedSelection && switchedSelection.basePropId === materialId)
    ? switchedSelection.id
    : materialId;

  const [itemSearchTerm, setItemSearchTerm] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [activeMobileTab, setActiveMobileTab] = useState('all'); // 'all' | 'purchases' | 'production' | 'sales' | 'same_category'
  const [hoverTooltip, setHoverTooltip] = useState(null); // { text, x, y }

  // Per-panel Search (auto-isolated per selectedId) & Sort states
  const [panelFilters, setPanelFilters] = useState({
    targetId: null,
    purchase: '',
    sales: '',
    production: '',
    category: ''
  });
  const purchaseSearch = panelFilters.targetId === selectedId ? panelFilters.purchase : '';
  const salesSearch = panelFilters.targetId === selectedId ? panelFilters.sales : '';
  const productionSearch = panelFilters.targetId === selectedId ? panelFilters.production : '';
  const categorySearch = panelFilters.targetId === selectedId ? panelFilters.category : '';

  const updatePanelFilter = useCallback((field, value) => {
    setPanelFilters((prev) => ({
      ...(prev.targetId === selectedId
        ? prev
        : { targetId: selectedId, purchase: '', sales: '', production: '', category: '' }),
      targetId: selectedId,
      [field]: value
    }));
  }, [selectedId]);

  const setPurchaseSearch = useCallback((v) => updatePanelFilter('purchase', v), [updatePanelFilter]);
  const setSalesSearch = useCallback((v) => updatePanelFilter('sales', v), [updatePanelFilter]);
  const setProductionSearch = useCallback((v) => updatePanelFilter('production', v), [updatePanelFilter]);
  const setCategorySearch = useCallback((v) => updatePanelFilter('category', v), [updatePanelFilter]);

  const [purchaseSort, setPurchaseSort] = useState({ key: 'date', dir: 'desc' });
  const [salesSort, setSalesSort] = useState({ key: 'date', dir: 'desc' });
  const [productionSort, setProductionSort] = useState({ key: 'date', dir: 'desc' });
  const [categorySort, setCategorySort] = useState({ key: 'name', dir: 'asc' });

  const handleSwitchMaterial = useCallback((newId) => {
    setSwitchedSelection({ basePropId: materialId, id: newId });
    setHoverTooltip(null);
    if (onSelectMaterial) onSelectMaterial(newId);
  }, [materialId, onSelectMaterial]);

  usePrintScope('rm-stock-query', Boolean(isOpen));

  // Keyboard navigation: Esc to close, H for history, Ctrl+P for print, F4 for search
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (isSearchOpen) {
          setIsSearchOpen(false);
        } else {
          onClose();
        }
      } else if (e.key === 'F4') {
        e.preventDefault();
        setIsSearchOpen((prev) => !prev);
      } else if ((e.key === 'h' || e.key === 'H') && !['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)) {
        if (onOpenHistory && selectedId) {
          onOpenHistory(selectedId);
        }
      } else if ((e.key === 'p' || e.key === 'P') && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        triggerScopedPrint('rm-stock-query');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onOpenHistory, selectedId, isSearchOpen]);

  // Fetch live full stock query data
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['rm-stock-query', selectedId],
    queryFn: async () => {
      if (!selectedId) return null;
      const res = await api.get(`/rm-stock/${selectedId}/history`);
      return res.data;
    },
    enabled: !!selectedId && isOpen,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  // Fetch live company details from /setup/tax
  const { data: taxSettings } = useQuery({
    queryKey: ['setup-tax-settings'],
    queryFn: async () => {
      const res = await api.get('/setup/tax');
      return res.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const liveCompanyName = taxSettings?.companyName?.trim() || 'LEONE';

  // Dynamic Financial Year (e.g. 2026-2027)
  const financialYear = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const startYear = month >= 3 ? year : year - 1;
    return `${startYear}-${startYear + 1}`;
  }, []);

  const material = data?.material;
  const summary = data?.summary;
  const costing = data?.costingSummary;
  const purchases = useMemo(() => data?.purchases ?? [], [data?.purchases]);
  const usages = useMemo(() => {
    const rawUsages = data?.productionUsages ?? [];
    const seen = new Set();
    return rawUsages.filter((u, idx) => {
      const key = `${u.batchId || u.batchNumber}_${u.id || idx}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [data?.productionUsages]);
  const resales = useMemo(() => data?.resales ?? [], [data?.resales]);
  const productSales = useMemo(() => data?.productSales ?? [], [data?.productSales]);
  const categoryItems = useMemo(() => data?.categoryItems ?? [], [data?.categoryItems]);

  const formatINR = (val) => {
    return '₹' + Number(val || 0).toLocaleString('en-IN', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  };

  const formatDate = (d) => {
    if (!d) return '—';
    try {
      return new Date(d).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: '2-digit',
      });
    } catch {
      return String(d);
    }
  };

  const baseUom = material?.unit || material?.unitId || 'Units';
  const altUom = material?.alternateUom;
  const hasAlt = Boolean(material?.hasAlternateUom && altUom);
  const conversionFactor = Number(material?.conversionFactor || 1);

  const currentQty = Number(material?.currentStock || 0);
  const altQty = hasAlt && conversionFactor > 0 ? (currentQty / conversionFactor).toFixed(2) : null;

  const costPrice = costing?.avgCostPrice ?? Number(material?.ratePerUnit || 0);
  const standardCost = costing?.standardCost ?? Number(material?.masterRate || material?.ratePerUnit || 0);
  const latestPurchaseRate = costing?.latestPurchaseRate ?? (costing?.lastPurchase?.rate || costPrice);
  const closingValue = costing?.closingValue ?? (currentQty * (latestPurchaseRate || costPrice));

  // 1. ALL Purchases (untruncated) + Filter & Sort
  const allPurchases = useMemo(() => purchases, [purchases]);
  const filteredPurchases = useMemo(() => {
    const filtered = allPurchases.filter((p) =>
      matchesSearchQuery(purchaseSearch, [
        p.supplierName,
        p.referenceNo,
        Array.isArray(p.batches) ? p.batches.join(' ') : '',
        formatDate(p.invoiceDate || p.orderDate),
        p.orderedQty,
        p.uom,
        p.itemTotal
      ])
    );
    return sortTableRows(filtered, purchaseSort, {
      date: (p) => new Date(p.invoiceDate || p.orderDate || 0),
      party: (p) => `${p.supplierName || ''} ${p.referenceNo || ''}`,
      batch: (p) => (Array.isArray(p.batches) ? p.batches.join(', ') : ''),
      qty: (p) => Number(p.orderedQty || 0),
      rate: (p) => Number(p.unitPriceWithGst || p.unitPrice || 0),
      gst: (p) => Number(p.gstPercentage || 0),
      amount: (p) => Number(p.itemTotal || 0),
    });
  }, [allPurchases, purchaseSearch, purchaseSort]);

  // 2. Invoice-Converted Sales ONLY (Direct RM Invoice Sales + Linked Product Invoice Sales)
  const allInvoiceSales = useMemo(() => {
    const seenIds = new Set();
    const list = [];
    for (const r of [...resales, ...productSales]) {
      if (!isConvertedInvoiceSale(r)) continue;
      if (seenIds.has(r.id)) continue;
      seenIds.add(r.id);

      const isDirectRm = r.saleKind === 'RM_DIRECT';
      const itemLabel = isDirectRm
        ? `${r.productName || material?.name || 'Raw Material'} • Direct RM`
        : `${r.productName || 'Finished Product'}${r.productCode ? ` (${r.productCode})` : ''}`;

      list.push({
        ...r,
        isDirectRm,
        itemLabel,
        typeLabel: isDirectRm
          ? (String(r.docType || '').toUpperCase() === 'POS' ? 'RM POS' : 'RM Sale')
          : (String(r.docType || '').toUpperCase() === 'POS' ? 'POS Invoice' : 'Tax Invoice'),
        effectiveDate: r.orderDate || r.deliveryDate || new Date(),
        effectiveInvoiceNo: r.docNo || r.referenceNo || 'N/A',
      });
    }
    list.sort((a, b) => new Date(b.effectiveDate) - new Date(a.effectiveDate));
    return list;
  }, [resales, productSales, material?.name]);

  const filteredSales = useMemo(() => {
    const filtered = allInvoiceSales.filter((s) =>
      matchesSearchQuery(salesSearch, [
        s.customerName,
        s.effectiveInvoiceNo,
        s.referenceNo,
        s.itemLabel,
        s.batchNo,
        s.typeLabel,
        formatDate(s.effectiveDate),
        s.quantity,
        s.subtotal
      ])
    );
    return sortTableRows(filtered, salesSort, {
      date: (s) => new Date(s.effectiveDate || 0),
      party: (s) => `${s.customerName || ''} ${s.effectiveInvoiceNo || ''} ${s.itemLabel || ''}`,
      qty: (s) => Number(s.quantity || 0),
      rate: (s) => Number(s.unitPrice || 0),
      type: (s) => s.typeLabel,
      amount: (s) => Number(s.subtotal || 0),
    });
  }, [allInvoiceSales, salesSearch, salesSort]);

  // 3. Production Batches (all usages) + Filter & Sort
  const filteredProduction = useMemo(() => {
    const filtered = usages.filter((u) =>
      matchesSearchQuery(productionSearch, [
        u.batchNumber,
        u.batchReferenceNo,
        u.productOnlyName,
        u.productName,
        u.dayLabel,
        u.batchNoTakenFrom,
        u.internalBatchNo,
        formatDate(u.date),
        u.actualUsedQty
      ])
    );
    return sortTableRows(filtered, productionSort, {
      date: (u) => new Date(u.date || 0),
      batch: (u) => u.batchNumber || u.batchReferenceNo || '',
      product: (u) => `${u.productOnlyName || u.productName || ''} ${u.dayLabel || ''}`,
      qty: (u) => Number(u.actualUsedQty || 0),
      lot: (u) => u.batchNoTakenFrom || u.internalBatchNo || '',
      rate: (u) => Number(u.poRate || u.unitCost || 0),
      amount: (u) => Number(u.calculatedPrice || u.totalCost || 0),
    });
  }, [usages, productionSearch, productionSort]);

  // 4. Items of Same Category + Filter & Sort
  const filteredCategoryItems = useMemo(() => {
    const filtered = categoryItems.filter((ci) =>
      matchesSearchQuery(categorySearch, [ci.code, ci.name, ci.uom, ci.quantity, ci.cost, ci.totalValue])
    );
    return sortTableRows(filtered, categorySort, {
      name: (ci) => `${ci.name || ''} ${ci.code || ''}`,
      qty: (ci) => Number(ci.quantity || 0),
      cost: (ci) => Number(ci.cost || 0),
      value: (ci) => Number(ci.totalValue || 0),
    });
  }, [categoryItems, categorySearch, categorySort]);

  // Filtered Totals Helpers
  const purchasesTotalQty = useMemo(
    () => Number(filteredPurchases.reduce((acc, p) => acc + Number(p.orderedQty || 0), 0).toFixed(4)),
    [filteredPurchases]
  );
  const purchasesTotalAmt = useMemo(
    () => Number(filteredPurchases.reduce((acc, p) => acc + Number(p.itemTotal || 0), 0).toFixed(2)),
    [filteredPurchases]
  );

  const salesTotalQty = useMemo(
    () => Number(filteredSales.reduce((acc, s) => acc + Number(s.quantity || 0), 0).toFixed(4)),
    [filteredSales]
  );
  const salesTotalAmt = useMemo(
    () => Number(filteredSales.reduce((acc, s) => acc + Number(s.subtotal || 0), 0).toFixed(2)),
    [filteredSales]
  );

  const productionFilteredQty = useMemo(
    () => Number(filteredProduction.reduce((acc, u) => acc + (u.isCancelled ? 0 : Number(u.effectiveUsedQty ?? u.actualUsedQty ?? 0)), 0).toFixed(4)),
    [filteredProduction]
  );
  const productionFilteredAmt = useMemo(
    () => Number(filteredProduction.reduce((acc, u) => acc + (u.isCancelled ? 0 : Number(u.effectiveTotalCost ?? u.totalCost ?? 0)), 0).toFixed(2)),
    [filteredProduction]
  );

  // Header banners
  const lastPurchase = costing?.lastPurchase || (purchases[0] ? {
    date: purchases[0].invoiceDate || purchases[0].orderDate,
    partyName: purchases[0].supplierName,
    quantity: purchases[0].orderedQty,
    uom: purchases[0].uom || baseUom,
    rate: purchases[0].unitPriceWithGst || purchases[0].unitPrice,
    amount: purchases[0].itemTotal,
    referenceNo: purchases[0].referenceNo,
  } : null);

  const lastSale = allInvoiceSales[0] ? {
    date: allInvoiceSales[0].effectiveDate,
    partyName: allInvoiceSales[0].customerName,
    quantity: allInvoiceSales[0].quantity,
    uom: allInvoiceSales[0].uom,
    rate: allInvoiceSales[0].unitPrice,
    amount: allInvoiceSales[0].subtotal,
    invoiceNo: allInvoiceSales[0].effectiveInvoiceNo,
  } : null;

  // Filtered materials for quick switch dropdown
  const filteredMaterials = useMemo(() => {
    if (!itemSearchTerm.trim()) return allMaterials.slice(0, 15);
    return fuzzyFilterAndSort(allMaterials, itemSearchTerm, (m) => [m.name, m.code]).slice(0, 15);
  }, [allMaterials, itemSearchTerm]);

  const showHoverTooltip = (text, e) => {
    if (!text) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setHoverTooltip({
      text,
      x: Math.min(rect.left, window.innerWidth - 280),
      y: rect.bottom + 6
    });
  };

  // Export to Excel handler
  const handleExportExcel = () => {
    if (!material) return;
    const wb = XLSX.utils.book_new();

    const summaryRows = [
      ['MATERIAL STOCK QUERY OVERVIEW', `${liveCompanyName} ${financialYear}`],
      ['Generated On', new Date().toLocaleString('en-IN')],
      [],
      ['Item Code', material.code],
      ['Item Name', material.name],
      ['Print Name', material.printName || material.name],
      ['Category', material.category],
      ['Base UOM', baseUom],
      ['Alternate UOM', hasAlt ? `${material.alternateUom} (1 ${material.alternateUom} = ${conversionFactor} ${baseUom})` : 'None'],
      ['Consumption Unit', material.consumptionUnit || '—'],
      ['HSN Code', material.hsnCode || '—'],
      ['Opening Stock', `${material.openingStock || 0} ${baseUom}`],
      ['Closing Balance', `${currentQty} ${baseUom}`],
      ['Alternate Balance', hasAlt ? `${altQty} ${altUom}` : '—'],
      ['Closing Value', formatINR(closingValue)],
      ['Avg. Cost Price', formatINR(costPrice)],
      ['Valuation Rate', formatINR(latestPurchaseRate)],
      ['Standard Master Rate', formatINR(standardCost)],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summaryRows), 'Stock Overview');

    const purchaseRows = [
      ['Invoice/Order Date', 'Supplier / Party Name', 'PO Number', 'Batch Numbers', 'Quantity', 'UOM', 'Rate (INR)', 'GST %', 'Total Amount (INR)'],
      ...filteredPurchases.map((p) => [
        formatDate(p.invoiceDate || p.orderDate),
        p.supplierName,
        p.referenceNo,
        Array.isArray(p.batches) && p.batches.length > 0 ? p.batches.join(', ') : '—',
        p.orderedQty,
        p.uom,
        p.unitPriceWithGst || p.unitPrice,
        p.gstPercentage || 0,
        p.itemTotal,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(purchaseRows), 'Purchases (Inward)');

    const salesRows = [
      ['Invoice Date', 'Customer Name', 'Invoice No', 'Item / Product Sold', 'Batch No', 'Type', 'Quantity', 'UOM', 'Rate (INR)', 'Total Amount (INR)'],
      ...filteredSales.map((s) => [
        formatDate(s.effectiveDate),
        s.customerName,
        s.effectiveInvoiceNo,
        s.itemLabel,
        s.batchNo || '—',
        s.typeLabel,
        s.quantity,
        s.uom,
        s.unitPrice,
        s.subtotal,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(salesRows), 'Sales (Invoices)');

    const productionRows = [
      ['Batch No', 'Product Name', 'Day', 'Consumed Qty', 'UOM', 'Batch No Taken From', 'PO Rate (INR)', 'Calculated Price Used (INR)', 'Batch Status'],
      ...filteredProduction.map((u) => [
        u.batchNumber || u.batchReferenceNo || 'N/A',
        u.productOnlyName || u.productName || 'Finished Product',
        u.dayLabel || '—',
        u.actualUsedQty,
        baseUom,
        u.batchNoTakenFrom || u.internalBatchNo || 'Primary RM Batch',
        u.poRate || u.unitCost,
        u.calculatedPrice || u.totalCost,
        u.batchStatus || 'Completed'
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(productionRows), 'Production Batches');

    const sameCategoryRows = [
      ['Item Code', 'Item Name', 'Quantity', 'UOM', 'Cost (INR)', 'Total Value (INR)'],
      ...filteredCategoryItems.map((ci) => [
        ci.code,
        ci.name,
        ci.quantity,
        ci.uom,
        ci.cost,
        ci.totalValue,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sameCategoryRows), 'Same Category');

    XLSX.writeFile(wb, `Stock_Query_${material?.code || 'item'}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (!isOpen) return null;

  return (
    <div
      data-print-root="true"
      className="fixed inset-0 z-50 flex flex-col w-screen h-screen bg-slate-950/75 backdrop-blur-xs select-none overflow-hidden"
    >
      <div
        className="w-full h-full flex flex-col bg-slate-100 dark:bg-slate-950 font-sans text-slate-800 dark:text-slate-100 overflow-hidden shadow-2xl"
        role="dialog"
        aria-modal="true"
      >
        {/* Instant Floating Tooltip (avoids table scroll clipping) */}
        {hoverTooltip && (
          <div
            className="fixed z-[90] pointer-events-none px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold shadow-xl border border-slate-700 max-w-xs break-words animate-in fade-in duration-75"
            style={{ left: `${hoverTooltip.x}px`, top: `${hoverTooltip.y}px` }}
          >
            {hoverTooltip.text}
          </div>
        )}

        {/* =========================================================
            TOP NAVIGATION BAR
        ========================================================= */}
        <header className="bg-gradient-to-r from-slate-900 via-slate-900 to-indigo-950 border-b border-slate-800 text-white px-2.5 sm:px-4 py-1.5 sm:py-2 flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 min-h-10 shadow-sm z-30">
          {/* Left Title */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0">
            <div className="w-6 h-6 rounded-md bg-gradient-to-br from-indigo-500 to-blue-600 flex items-center justify-center text-white font-bold text-xs shadow-xs shrink-0">
              <Boxes className="w-3.5 h-3.5" />
            </div>
            <div className="flex items-baseline gap-1.5 truncate">
              <span className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-white whitespace-nowrap">
                RM Stock Query
              </span>
              <span className="text-[10px] sm:text-[11px] text-slate-400 font-medium hidden md:inline truncate">
                • <strong className="text-amber-300 uppercase tracking-tight">{liveCompanyName} {financialYear}</strong>
              </span>
            </div>
          </div>

          {/* Center: Quick Item Switcher */}
          <div className="relative flex-1 sm:flex-none max-w-[200px] sm:max-w-xs mx-1">
            <button
              type="button"
              onClick={() => setIsSearchOpen(!isSearchOpen)}
              className="w-full inline-flex items-center justify-between sm:justify-start gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 text-[10px] sm:text-[11px] font-semibold bg-slate-800/90 hover:bg-slate-800 text-slate-200 hover:text-white rounded-md border border-slate-700 transition-all cursor-pointer shadow-2xs hover:border-indigo-400"
              title="Switch Stock Item (F4)"
            >
              <div className="flex items-center gap-1 truncate min-w-0">
                <Search className="w-3 h-3 text-indigo-400 shrink-0" />
                <span className="font-mono text-indigo-300 font-bold text-[9px] sm:text-[10px] shrink-0">
                  [{material?.code || 'Select'}]
                </span>
                <span className="truncate text-left">{material?.name || 'Switch Item'}</span>
              </div>
              <kbd className="hidden lg:inline text-[9px] bg-slate-700 text-slate-300 px-1 rounded font-mono shrink-0 ml-1">F4</kbd>
            </button>

            {isSearchOpen && (
              <>
                <div
                  className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-2xs sm:hidden"
                  onClick={() => setIsSearchOpen(false)}
                />
                <div className="fixed sm:absolute inset-x-3 sm:inset-x-auto sm:right-0 top-12 sm:top-full mt-1.5 w-auto sm:w-96 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl sm:rounded-lg shadow-2xl z-50 p-2.5 text-slate-800 dark:text-slate-100 animate-in fade-in slide-in-from-top-2 duration-150 max-h-[80vh] flex flex-col">
                  <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800 sm:hidden">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">Select Stock Material</span>
                    <button
                      type="button"
                      onClick={() => setIsSearchOpen(false)}
                      className="p-1 text-slate-400 hover:text-slate-600 rounded"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 px-2 py-1.5 bg-slate-100 dark:bg-slate-800 rounded border border-slate-200 dark:border-slate-700 mb-2 shrink-0">
                    <Search className="w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="text"
                      placeholder="Search code or name..."
                      value={itemSearchTerm}
                      onChange={(e) => setItemSearchTerm(e.target.value)}
                      autoFocus
                      className="w-full bg-transparent text-xs text-slate-800 dark:text-white outline-none placeholder:text-slate-400"
                    />
                    {itemSearchTerm && (
                      <button type="button" onClick={() => setItemSearchTerm('')} className="text-slate-400 hover:text-slate-600">
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div className="flex-1 overflow-y-auto max-h-60 sm:max-h-52 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {filteredMaterials.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          handleSwitchMaterial(m.id);
                          setIsSearchOpen(false);
                          setItemSearchTerm('');
                        }}
                        className={`w-full text-left px-2.5 py-2 sm:py-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded flex items-center justify-between transition-colors cursor-pointer ${
                          m.id === selectedId ? 'bg-indigo-50/90 dark:bg-indigo-950 font-bold text-indigo-600 dark:text-indigo-400' : ''
                        }`}
                      >
                        <div className="truncate mr-2 min-w-0">
                          <span className="font-mono text-[10px] text-slate-400 mr-1.5">[{m.code}]</span>
                          <span className="truncate">{m.name}</span>
                        </div>
                        <span className="text-[10px] text-slate-400 font-mono shrink-0">
                          {m.availableQuantity ?? m.currentStock ?? 0} {m.unit || ''}
                        </span>
                      </button>
                    ))}
                    {filteredMaterials.length === 0 && (
                      <div className="p-3 text-center text-xs text-slate-400">No matching materials found</div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Right Action Buttons */}
          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (onOpenHistory && selectedId) {
                  onOpenHistory(selectedId);
                }
              }}
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-[10px] sm:text-[11px] font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-md transition-all shadow-xs cursor-pointer active:scale-95"
              title="Open Detailed Material History Drawer (H)"
            >
              <Clock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">History</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-[10px] sm:text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-md transition-all shadow-xs cursor-pointer active:scale-95"
              title="Export Stock Query to Excel (.xlsx)"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Export</span>
            </button>

            <button
              type="button"
              onClick={() => triggerScopedPrint('rm-stock-query')}
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-[10px] sm:text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-md border border-slate-700 transition-all shadow-xs cursor-pointer active:scale-95"
              title="Print Stock Query (Ctrl+P)"
            >
              <Printer className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Print</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="w-7 h-7 inline-flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-rose-600/80 transition-colors ml-1 cursor-pointer"
              title="Close Stock Query (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* =========================================================
            MODAL BODY CONTENT
        ========================================================= */}
        <div className="flex-1 min-h-0 overflow-y-auto p-2 sm:p-2.5 flex flex-col gap-2">
          {isLoading ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 py-16">
              <RefreshCw className="w-8 h-8 text-indigo-600 animate-spin mb-2" />
              <p className="text-xs font-semibold text-slate-500">Fetching live stock details...</p>
            </div>
          ) : !material ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 py-12">
              <AlertTriangle className="w-8 h-8 text-amber-500 mb-2" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Material not found</p>
              <button type="button" onClick={() => refetch()} className="mt-2 text-xs text-indigo-600 underline cursor-pointer">Retry</button>
            </div>
          ) : (
            <>
              {/* =========================================================
                  MOBILE MASTER INFO CARD (< md)
              ========================================================= */}
              <div className="md:hidden bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl p-3 shadow-xs space-y-2.5 text-xs shrink-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 border border-indigo-200/80 dark:border-indigo-800">
                    {material.code}
                  </span>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700">
                    ♦ {material.category || 'Primary'}
                  </span>
                  {material.hsnCode && (
                    <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-50 dark:bg-slate-850 text-slate-500 border border-slate-200 dark:border-slate-700">
                      HSN: {material.hsnCode}
                    </span>
                  )}
                </div>

                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
                    {material.name}
                  </h2>
                  {material.printName && material.printName !== material.name && (
                    <p className="text-[10px] text-slate-400 italic mt-0.5">({material.printName})</p>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/50">
                    <span className="text-[9px] uppercase tracking-wider font-bold text-emerald-800 dark:text-emerald-400 block">
                      Closing Balance
                    </span>
                    <div className="mt-0.5">
                      <span className={`font-mono font-black text-sm block ${currentQty <= 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-300'}`}>
                        {currentQty < 0 ? `(-)${Math.abs(currentQty)}` : currentQty} {baseUom}
                      </span>
                      {hasAlt && altQty && (
                        <span className="text-[9px] font-mono text-emerald-600 dark:text-emerald-400 font-semibold block mt-0.5">
                          = {altQty} {altUom}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="p-2 rounded-lg bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/50">
                    <span className="text-[9px] uppercase tracking-wider font-bold text-blue-800 dark:text-blue-400 block">
                      Closing Value
                    </span>
                    <div className="mt-0.5">
                      <span className="font-mono font-black text-sm text-blue-900 dark:text-blue-200 block">
                        {formatINR(closingValue)}
                      </span>
                      <span className="text-[9px] text-blue-600 dark:text-blue-400 font-medium block mt-0.5">
                        Avg. Cost Valuation
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-x-2 gap-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
                  <div>
                    <span className="text-[10px] text-slate-400 block">Cost Price:</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                      {formatINR(costPrice)} <span className="text-[9px] font-normal text-slate-400">/{baseUom}</span>
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Std Selling Price:</span>
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                      {formatINR(latestPurchaseRate)} <span className="text-[9px] font-normal text-slate-400">/{baseUom}</span>
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Standard Cost:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      {formatINR(standardCost)} <span className="text-[9px] font-normal text-slate-400">/{baseUom}</span>
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-slate-400 block">Costing Method:</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-300">Avg. Cost</span>
                  </div>
                </div>
              </div>

              {/* =========================================================
                  DESKTOP MASTER INFORMATION BOX (>= md)
              ========================================================= */}
              <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden shrink-0 text-xs">
                <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-slate-800">
                  {/* Left Column */}
                  <div className="p-2 sm:px-3.5 sm:py-2 space-y-1">
                    <div className="flex items-baseline justify-between leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium w-28">Name</span>
                      <span className="font-bold text-slate-900 dark:text-white truncate flex-1 text-left">
                        : {material.name}
                        {material.printName && material.printName !== material.name && (
                          <span className="text-slate-400 font-normal italic ml-1">({material.printName})</span>
                        )}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium w-28">Group</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 flex-1 text-left">
                        : ♦ {material.category || 'Primary'}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between leading-tight bg-gradient-to-r from-emerald-50 to-emerald-50/40 dark:from-emerald-950/50 dark:to-emerald-950/20 px-2 py-0.5 rounded-md border border-emerald-200/80 dark:border-emerald-800/40">
                      <span className="text-emerald-800 dark:text-emerald-300 font-bold text-[11px] w-28">Closing Balance</span>
                      <div className="flex-1 flex items-baseline justify-between">
                        <span className={`font-mono font-black text-xs sm:text-sm ${currentQty <= 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-300'}`}>
                          : {currentQty < 0 ? `(-)${Math.abs(currentQty)}` : currentQty} {baseUom}
                        </span>
                        {hasAlt && altQty && (
                          <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold font-mono">
                            (= {altQty} {altUom})
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-baseline justify-between leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium w-28">Cost price</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200 flex-1 text-left">
                        : {formatINR(costPrice)} / {baseUom}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium w-28">Costing method</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300 flex-1 text-left">
                        : Avg. Cost
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium w-28">Standard cost</span>
                      <span className="font-mono text-slate-700 dark:text-slate-300 flex-1 text-left">
                        : {formatINR(standardCost)} / {baseUom}
                      </span>
                    </div>
                  </div>

                  {/* Right Column */}
                  <div className="p-2 sm:px-3.5 sm:py-2 space-y-1">
                    <div className="flex items-baseline justify-between leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium w-36">Part No.</span>
                      <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 flex-1 text-left">
                        : {material.code}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium w-36">Category</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 flex-1 text-left">
                        : ♦ {material.category || 'Not Applicable'}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between leading-tight bg-gradient-to-r from-blue-50 to-indigo-50/40 dark:from-blue-950/50 dark:to-indigo-950/20 px-2 py-0.5 rounded-md border border-blue-200/80 dark:border-blue-800/40">
                      <span className="text-blue-800 dark:text-blue-300 font-bold text-[11px] w-36">Closing value</span>
                      <span className="font-mono font-black text-xs sm:text-sm text-blue-900 dark:text-blue-200 flex-1 text-left">
                        : {formatINR(closingValue)}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium w-36">Standard selling price</span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200 flex-1 text-left">
                        : {formatINR(latestPurchaseRate)} / {baseUom}
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-medium w-36">Market valuation method</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-300 flex-1 text-left">
                        : Avg. Price
                      </span>
                    </div>

                    <div className="flex items-baseline justify-between leading-tight text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400 font-medium w-36">HSN & Formula</span>
                      <span className="font-mono text-slate-700 dark:text-slate-300 flex-1 text-left truncate">
                        : HSN {material.hsnCode || 'N/A'} {hasAlt ? `• 1 ${material.alternateUom} = ${conversionFactor} ${baseUom}` : ''}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* =========================================================
                  MOBILE SECTION SWITCHER PILLS (< lg)
              ========================================================= */}
              <div className="lg:hidden flex items-center gap-1.5 overflow-x-auto py-1 px-0.5 shrink-0 no-scrollbar">
                <button
                  type="button"
                  onClick={() => setActiveMobileTab('all')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    activeMobileTab === 'all'
                      ? 'bg-indigo-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  All Sections
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMobileTab('purchases')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    activeMobileTab === 'purchases'
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  Purchases ({allPurchases.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMobileTab('sales')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    activeMobileTab === 'sales'
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  Sales ({allInvoiceSales.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMobileTab('production')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    activeMobileTab === 'production'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  Production ({usages.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMobileTab('same_category')}
                  className={`px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                    activeMobileTab === 'same_category'
                      ? 'bg-purple-600 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800'
                  }`}
                >
                  Related ({categoryItems.length})
                </button>
              </div>

              {/* =========================================================
                  MOBILE RESPONSIVE CARDS VIEW (< lg)
              ========================================================= */}
              <div className="lg:hidden flex flex-col gap-2.5">
                {/* 1. Mobile Purchases */}
                {(activeMobileTab === 'all' || activeMobileTab === 'purchases') && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
                    <div className="bg-slate-100 dark:bg-slate-850 px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                          <TrendingUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                          Purchases ({filteredPurchases.length})
                        </span>
                      </div>
                      <PanelSearchInput value={purchaseSearch} onChange={setPurchaseSearch} placeholder="Filter PO / Vendor..." />
                    </div>

                    {filteredPurchases.length === 0 ? (
                      <div className="p-6 text-center text-slate-400 italic text-xs">
                        No matching purchases recorded
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredPurchases.map((p, idx) => (
                          <div key={p.id || idx} className="p-3 space-y-1.5 hover:bg-blue-50/30 dark:hover:bg-blue-950/20 transition-colors">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="font-bold text-slate-900 dark:text-slate-100 text-xs cursor-help"
                                title={p.supplierName}
                              >
                                {formatShortName(p.supplierName, 8)}
                              </span>
                              <span className="font-mono text-[10px] text-slate-400 whitespace-nowrap">
                                {formatDate(p.invoiceDate || p.orderDate)}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                              <a
                                href={`/purchase-orders/${p.id}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                title={`Open ${p.referenceNo} (${p.supplierName})`}
                              >
                                <span>PO: {p.referenceNo}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>

                              {Array.isArray(p.batches) && p.batches.length > 0 && (
                                <div className="flex flex-wrap gap-1 justify-end">
                                  {p.batches.map((bn, bIdx) => (
                                    <span key={bIdx} className="px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                      {bn}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-baseline gap-1.5 flex-wrap">
                                <span className="font-mono font-bold text-blue-700 dark:text-blue-300 text-sm">
                                  {p.orderedQty} {p.uom || baseUom}
                                </span>
                                <span className="text-[10px] text-slate-400">@</span>
                                <span className="font-mono text-slate-700 dark:text-slate-300 font-semibold">
                                  ₹{Number(p.unitPriceWithGst || p.unitPrice || 0).toFixed(2)}
                                </span>
                                {p.gstPercentage > 0 && (
                                  <span className="text-[9px] px-1 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 font-mono">
                                    {p.gstPercentage}% GST
                                  </span>
                                )}
                              </div>
                              <span className="font-mono font-black text-slate-900 dark:text-white text-sm">
                                {formatINR(p.itemTotal)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="bg-slate-50 dark:bg-slate-950 px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
                      <span className="font-bold text-slate-500 uppercase text-[10px]">Total Inflow:</span>
                      <span className="font-black text-slate-900 dark:text-white">
                        {purchasesTotalQty} {baseUom} • {formatINR(purchasesTotalAmt)}
                      </span>
                    </div>
                  </div>
                )}

                {/* 2. Mobile Sales (Converted to Invoice Only) */}
                {(activeMobileTab === 'all' || activeMobileTab === 'sales') && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
                    <div className="bg-slate-100 dark:bg-slate-850 px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                        <ShoppingCart className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                        Sales ({filteredSales.length})
                      </span>
                      <PanelSearchInput value={salesSearch} onChange={setSalesSearch} placeholder="Filter Invoice / Customer..." />
                    </div>

                    {filteredSales.length === 0 ? (
                      <div className="p-6 text-center text-slate-400 italic text-xs">
                        No converted invoice sales recorded
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredSales.map((s, idx) => (
                          <div key={s.id || idx} className="p-3 space-y-1.5 hover:bg-rose-50/30 dark:hover:bg-rose-950/20 transition-colors">
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-bold text-slate-900 dark:text-slate-100 text-xs truncate" title={s.customerName}>
                                {formatShortName(s.customerName, 14)}
                              </span>
                              <span className="px-1.5 py-0.2 rounded text-[9px] font-bold uppercase bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300">
                                {s.typeLabel}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <a
                                href={`/sales/list?id=${encodeURIComponent(s.orderId)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-mono font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                              >
                                <span>{s.effectiveInvoiceNo}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                              <span className="text-slate-500 dark:text-slate-400 truncate max-w-[180px]" title={s.itemLabel}>
                                {s.itemLabel}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div className="flex items-baseline gap-1.5">
                                <span className="font-mono font-bold text-rose-600 dark:text-rose-400 text-sm">
                                  {s.quantity} {s.uom}
                                </span>
                                <span className="text-[10px] text-slate-400">@</span>
                                <span className="font-mono text-slate-700 dark:text-slate-300 font-semibold">
                                  {formatINR(s.unitPrice)}
                                </span>
                              </div>
                              <span className="font-mono font-black text-slate-900 dark:text-white text-sm">
                                {formatINR(s.subtotal)}
                              </span>
                            </div>

                            <div className="text-[10px] font-mono text-slate-400 flex items-center justify-between">
                              <span>Date: {formatDate(s.effectiveDate)}</span>
                              {s.batchNo && <span>Batch: {s.batchNo}</span>}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="bg-slate-50 dark:bg-slate-950 px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
                      <span className="font-bold text-slate-500 uppercase text-[10px]">Total Invoice Sales:</span>
                      <span className="font-black text-slate-900 dark:text-white">
                        {filteredSales.length} Invoice{filteredSales.length === 1 ? '' : 's'} • {formatINR(salesTotalAmt)}
                      </span>
                    </div>
                  </div>
                )}

                {/* 3. Mobile Production Batches */}
                {(activeMobileTab === 'all' || activeMobileTab === 'production') && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
                    <div className="bg-slate-100 dark:bg-slate-850 px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                        <Factory className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        Production ({filteredProduction.length})
                      </span>
                      <PanelSearchInput value={productionSearch} onChange={setProductionSearch} placeholder="Filter Batch / Product..." />
                    </div>

                    {filteredProduction.length === 0 ? (
                      <div className="p-6 text-center text-slate-400 italic text-xs">
                        No production batches recorded
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredProduction.map((u, idx) => (
                          <div key={u.id || idx} className="p-3 space-y-1.5 hover:bg-emerald-50/30 dark:hover:bg-emerald-950/20 transition-colors">
                            <div className="flex items-center justify-between gap-2">
                              <a
                                href={`/production/standard?search=${encodeURIComponent(u.batchNumber || u.batchReferenceNo || '')}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-mono font-bold text-indigo-600 dark:text-indigo-400 text-xs hover:underline"
                              >
                                <span>{u.batchNumber || u.batchReferenceNo || 'Batch'}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                              <span className="text-[10px] text-slate-400 font-mono">
                                {formatDate(u.date)}
                              </span>
                            </div>

                            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-center gap-1.5 flex-wrap">
                              <span>{u.productOnlyName || u.productName || 'Finished Product'}</span>
                              {u.dayLabel && (
                                <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                                  {u.dayLabel}
                                </span>
                              )}
                            </div>

                            <div className="flex items-center justify-between gap-2 text-xs">
                              <div>
                                <span className="text-[10px] text-slate-400 mr-1">From:</span>
                                <span className="font-mono text-[10px] font-bold px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                  {u.batchNoTakenFrom || u.internalBatchNo || 'Primary RM Batch'}
                                </span>
                              </div>
                              <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 text-sm">
                                {u.actualUsedQty} {baseUom}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2 text-xs pt-1 border-t border-slate-100 dark:border-slate-800">
                              <span className="font-mono text-[11px] text-slate-500">
                                PO Rate: ₹{Number(u.poRate || u.unitCost || costPrice).toFixed(2)}
                              </span>
                              <span className="font-mono font-black text-slate-900 dark:text-white text-sm">
                                {formatINR(u.calculatedPrice || u.totalCost)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="bg-slate-50 dark:bg-slate-950 px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
                      <span className="font-bold text-slate-500 uppercase text-[10px]">Total Consumed:</span>
                      <span className="font-black text-slate-900 dark:text-white">
                        {productionFilteredQty} {baseUom} • {formatINR(productionFilteredAmt)}
                      </span>
                    </div>
                  </div>
                )}

                {/* 4. Mobile Items of Same Category */}
                {(activeMobileTab === 'all' || activeMobileTab === 'same_category') && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
                    <div className="bg-slate-100 dark:bg-slate-850 px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        Same Category ({filteredCategoryItems.length})
                      </span>
                      <PanelSearchInput value={categorySearch} onChange={setCategorySearch} placeholder="Filter items..." />
                    </div>

                    {filteredCategoryItems.length === 0 ? (
                      <div className="p-6 text-center text-slate-400 italic text-xs">
                        No other items in this category
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredCategoryItems.map((ci) => (
                          <div
                            key={ci.id}
                            onClick={() => handleSwitchMaterial(ci.id)}
                            className="p-3 flex items-center justify-between gap-2 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/50 cursor-pointer transition-colors"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-mono text-[9px] text-slate-400">[{ci.code}]</span>
                                <span className="font-bold text-slate-800 dark:text-slate-200 text-xs truncate">
                                  {ci.name}
                                </span>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="font-mono font-bold text-slate-900 dark:text-slate-100 text-xs">
                                {ci.quantity} {ci.uom}
                              </div>
                              <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                                {formatINR(ci.totalValue)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* =========================================================
                  DESKTOP VIEW (>= lg: 4-Panel Grid with Sort & Search)
              ========================================================= */}
              <div className="hidden lg:flex flex-col flex-1 min-h-0 gap-2 overflow-hidden">
                {/* TOP HALF: PURCHASES (LEFT) VS CONVERTED INVOICE SALES (RIGHT) */}
                <div className="flex-1 min-h-0 grid grid-cols-2 gap-2">
                  {/* PANEL 1: PURCHASES (ALL POs) */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden flex flex-col min-h-0 border-t-2 border-t-blue-500">
                    <div className="bg-gradient-to-r from-slate-50 via-blue-50/50 to-slate-50 dark:from-slate-900 dark:via-blue-950/30 dark:to-slate-900 px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 shrink-0 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <TrendingUp className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="font-black text-[11px] text-slate-900 dark:text-white uppercase tracking-wider whitespace-nowrap">
                          Purchases
                        </span>
                        <span className="px-1.5 py-0.2 rounded-full text-[9.5px] font-mono font-bold bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800 whitespace-nowrap">
                          {filteredPurchases.length}{purchaseSearch ? `/${allPurchases.length}` : ''} PO{allPurchases.length === 1 ? '' : 's'}
                        </span>
                        {lastPurchase && (
                          <span
                            className="hidden xl:inline-flex items-center gap-1 text-[9.5px] text-slate-500 dark:text-slate-400 truncate max-w-[180px]"
                            title={`Last: ${formatDate(lastPurchase.date)} • ${lastPurchase.partyName} • ${lastPurchase.quantity} ${lastPurchase.uom} @ ${formatINR(lastPurchase.rate)}`}
                          >
                            <span>Last:</span>
                            <strong className="font-mono text-slate-700 dark:text-slate-200">{formatDate(lastPurchase.date)}</strong>
                            <span className="text-indigo-600 dark:text-indigo-400 font-semibold">{formatShortName(lastPurchase.partyName, 8)}</span>
                          </span>
                        )}
                      </div>
                      <PanelSearchInput
                        value={purchaseSearch}
                        onChange={setPurchaseSearch}
                        placeholder="Search PO, vendor, lot..."
                        accentClass="focus-within:border-blue-400"
                      />
                    </div>

                    <div className="flex-1 min-h-0 overflow-auto">
                      <table className="w-full text-[11px] border-collapse">
                        <thead className="bg-slate-50 dark:bg-slate-950/90 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] font-bold uppercase sticky top-0 z-10 backdrop-blur-xs">
                          <tr>
                            <SortableTh label="Date" sortKey="date" sortState={purchaseSort} onSort={(k, d) => setPurchaseSort(prev => nextSortState(prev, k, d))} defaultDir="desc" />
                            <SortableTh label="Party (8 Chars) & PO" sortKey="party" sortState={purchaseSort} onSort={(k, d) => setPurchaseSort(prev => nextSortState(prev, k, d))} defaultDir="asc" />
                            <SortableTh label="Batch No" sortKey="batch" sortState={purchaseSort} onSort={(k, d) => setPurchaseSort(prev => nextSortState(prev, k, d))} defaultDir="asc" />
                            <SortableTh label="Qty" sortKey="qty" sortState={purchaseSort} onSort={(k, d) => setPurchaseSort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                            <SortableTh label="Rate" sortKey="rate" sortState={purchaseSort} onSort={(k, d) => setPurchaseSort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                            <SortableTh label="GST" sortKey="gst" sortState={purchaseSort} onSort={(k, d) => setPurchaseSort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                            <SortableTh label="Amount" sortKey="amount" sortState={purchaseSort} onSort={(k, d) => setPurchaseSort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-sans">
                          {filteredPurchases.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-6 text-center text-slate-400 italic text-[11px]">
                                {purchaseSearch ? 'No purchases match filter' : 'No purchases recorded'}
                              </td>
                            </tr>
                          ) : (
                            filteredPurchases.map((p, idx) => (
                              <tr key={p.id || idx} className="hover:bg-blue-50/50 dark:hover:bg-blue-950/30 transition-colors">
                                <td className="py-1.5 px-2 font-mono text-slate-500 whitespace-nowrap">
                                  {formatDate(p.invoiceDate || p.orderDate)}
                                </td>
                                <td className="py-1.5 px-2 whitespace-nowrap">
                                  <div className="inline-flex items-center gap-1.5">
                                    <span
                                      onMouseEnter={(e) => showHoverTooltip(p.supplierName, e)}
                                      onMouseLeave={() => setHoverTooltip(null)}
                                      title={p.supplierName}
                                      className="font-semibold text-slate-800 dark:text-slate-200 cursor-help border-b border-dotted border-slate-300 dark:border-slate-700"
                                    >
                                      {formatShortName(p.supplierName, 8)}
                                    </span>
                                    <a
                                      href={`/purchase-orders/${p.id}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      title={`Open ${p.referenceNo} (${p.supplierName}) in new tab`}
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-200/80 dark:border-indigo-800 text-[9.5px] font-mono font-bold text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900 hover:underline whitespace-nowrap shrink-0 transition-colors"
                                    >
                                      <span>{p.referenceNo}</span>
                                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                    </a>
                                  </div>
                                </td>
                                <td className="py-1.5 px-2 max-w-[140px]">
                                  {Array.isArray(p.batches) && p.batches.length > 0 ? (
                                    <div className="flex flex-wrap gap-1 items-center">
                                      {p.batches.map((bn, bIdx) => (
                                        <span
                                          key={bIdx}
                                          className="inline-block px-1.5 py-0.2 rounded text-[9px] font-mono font-bold bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800 whitespace-nowrap"
                                          title={`Batch Lot: ${bn}`}
                                        >
                                          {bn}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-slate-400 font-mono text-[10px]">—</span>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap tabular-nums">
                                  {p.orderedQty} {p.uom || baseUom}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                                  ₹{Number(p.unitPriceWithGst || p.unitPrice || 0).toFixed(2)}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-500 whitespace-nowrap tabular-nums">
                                  {p.gstPercentage ? `${p.gstPercentage}%` : '0%'}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                                  {formatINR(p.itemTotal)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 px-2.5 py-1 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[10px] font-mono shrink-0">
                      <span className="font-bold text-slate-500 uppercase">Total Inflow:</span>
                      <div className="flex items-center gap-2.5">
                        <span className="font-bold text-blue-700 dark:text-blue-300">
                          {purchasesTotalQty} {baseUom}
                        </span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {formatINR(purchasesTotalAmt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* PANEL 2: SALES (ONLY CONVERTED INVOICES ON DIRECT RM & PRODUCTS USING THIS RM) */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden flex flex-col min-h-0 border-t-2 border-t-rose-500">
                    <div className="bg-gradient-to-r from-slate-50 via-rose-50/40 to-slate-50 dark:from-slate-900 dark:via-rose-950/25 dark:to-slate-900 px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 shrink-0 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ShoppingCart className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span className="font-black text-[11px] text-slate-900 dark:text-white uppercase tracking-wider whitespace-nowrap">
                          Sales
                        </span>
                        <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">
                          Invoices Only ({filteredSales.length})
                        </span>
                        {lastSale && (
                          <span
                            className="hidden xl:inline-flex items-center gap-1 text-[9.5px] text-slate-500 dark:text-slate-400 truncate max-w-[160px]"
                            title={`Last Sale: ${formatDate(lastSale.date)} • ${lastSale.partyName} (${lastSale.invoiceNo}) • ${lastSale.quantity} ${lastSale.uom} @ ${formatINR(lastSale.rate)}`}
                          >
                            <span>Last:</span>
                            <strong className="font-mono text-slate-700 dark:text-slate-200">{formatDate(lastSale.date)}</strong>
                            <span className="text-rose-600 dark:text-rose-400 font-semibold">{formatShortName(lastSale.partyName, 8)}</span>
                          </span>
                        )}
                      </div>
                      <PanelSearchInput
                        value={salesSearch}
                        onChange={setSalesSearch}
                        placeholder="Search invoice, customer, product..."
                        accentClass="focus-within:border-rose-400"
                      />
                    </div>

                    <div className="flex-1 min-h-0 overflow-auto">
                      <table className="w-full text-[11px] border-collapse">
                        <thead className="bg-slate-50 dark:bg-slate-950/90 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] font-bold uppercase sticky top-0 z-10 backdrop-blur-xs">
                          <tr>
                            <SortableTh label="Date" sortKey="date" sortState={salesSort} onSort={(k, d) => setSalesSort(prev => nextSortState(prev, k, d))} defaultDir="desc" />
                            <SortableTh label="Customer & Invoice / Item" sortKey="party" sortState={salesSort} onSort={(k, d) => setSalesSort(prev => nextSortState(prev, k, d))} defaultDir="asc" />
                            <SortableTh label="Qty" sortKey="qty" sortState={salesSort} onSort={(k, d) => setSalesSort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                            <SortableTh label="Rate" sortKey="rate" sortState={salesSort} onSort={(k, d) => setSalesSort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                            <SortableTh label="Type" sortKey="type" sortState={salesSort} onSort={(k, d) => setSalesSort(prev => nextSortState(prev, k, d))} defaultDir="asc" align="center" />
                            <SortableTh label="Amount" sortKey="amount" sortState={salesSort} onSort={(k, d) => setSalesSort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-sans">
                          {filteredSales.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-6 text-center text-slate-400 italic text-[11px]">
                                {salesSearch
                                  ? 'No converted invoice sales match filter'
                                  : 'No invoice-converted sales recorded for this RM or its finished products'}
                              </td>
                            </tr>
                          ) : (
                            filteredSales.map((s, idx) => (
                              <tr key={s.id || idx} className="hover:bg-rose-50/40 dark:hover:bg-rose-950/25 transition-colors">
                                <td className="py-1.5 px-2 font-mono text-slate-500 whitespace-nowrap">
                                  {formatDate(s.effectiveDate)}
                                </td>
                                <td className="py-1.5 px-2 max-w-[200px]">
                                  <div className="flex items-center gap-1 flex-wrap">
                                    <span
                                      onMouseEnter={(e) => showHoverTooltip(`${s.customerName} — ${s.itemLabel}`, e)}
                                      onMouseLeave={() => setHoverTooltip(null)}
                                      title={`${s.customerName} — ${s.itemLabel}`}
                                      className="font-semibold text-slate-800 dark:text-slate-200 cursor-help border-b border-dotted border-slate-300 dark:border-slate-700 whitespace-nowrap"
                                    >
                                      {formatShortName(s.customerName, 8)}
                                    </span>
                                    <a
                                      href={`/sales/list?id=${encodeURIComponent(s.orderId)}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      onClick={(e) => e.stopPropagation()}
                                      title={`Open Invoice ${s.effectiveInvoiceNo} (${s.customerName})`}
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-rose-50 dark:bg-rose-950/70 border border-rose-200/80 dark:border-rose-800 text-[9.5px] font-mono font-bold text-rose-700 dark:text-rose-300 hover:underline whitespace-nowrap shrink-0"
                                    >
                                      <span>{s.effectiveInvoiceNo}</span>
                                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                    </a>
                                  </div>
                                  <div className="text-[9.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5" title={s.itemLabel}>
                                    {s.itemLabel}
                                  </div>
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-bold text-rose-600 dark:text-rose-400 whitespace-nowrap tabular-nums">
                                  {s.quantity} {s.uom}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                                  ₹{Number(s.unitPrice || 0).toFixed(2)}
                                </td>
                                <td className="py-1.5 px-2 text-center whitespace-nowrap">
                                  <span className={`inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold uppercase ${
                                    s.isDirectRm
                                      ? 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800'
                                      : 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                                  }`}>
                                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                                    <span>{s.typeLabel}</span>
                                  </span>
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                                  {formatINR(s.subtotal)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 px-2.5 py-1 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[10px] font-mono shrink-0">
                      <span className="font-bold text-slate-500 uppercase">Total Converted Sales:</span>
                      <div className="flex items-center gap-2.5">
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          {salesTotalQty} Units ({filteredSales.length} Inv)
                        </span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {formatINR(salesTotalAmt)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* BOTTOM HALF: PRODUCTION BATCHES (LEFT) VS SAME CATEGORY (RIGHT) */}
                <div className="flex-1 min-h-0 grid grid-cols-2 gap-2">
                  {/* PANEL 3: PRODUCTION BATCH CONSUMPTION DETAILS */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden flex flex-col min-h-0 border-t-2 border-t-emerald-500">
                    <div className="bg-gradient-to-r from-slate-50 via-emerald-50/50 to-slate-50 dark:from-slate-900 dark:via-emerald-950/30 dark:to-slate-900 px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Factory className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        <span className="font-black text-[11px] text-slate-900 dark:text-white uppercase tracking-wider whitespace-nowrap">
                          Production Batches
                        </span>
                        <span className="px-1.5 py-0.2 rounded-full text-[9.5px] font-mono font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">
                          {filteredProduction.length}{productionSearch ? `/${usages.length}` : ''} rows
                        </span>
                      </div>
                      <PanelSearchInput
                        value={productionSearch}
                        onChange={setProductionSearch}
                        placeholder="Search batch, product, lot..."
                        accentClass="focus-within:border-emerald-400"
                      />
                    </div>

                    <div className="flex-1 min-h-0 overflow-auto">
                      <table className="w-full text-[11px] border-collapse">
                        <thead className="bg-slate-50 dark:bg-slate-950/90 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] font-bold uppercase sticky top-0 z-10 backdrop-blur-xs">
                          <tr>
                            <SortableTh label="Date" sortKey="date" sortState={productionSort} onSort={(k, d) => setProductionSort(prev => nextSortState(prev, k, d))} defaultDir="desc" />
                            <SortableTh label="Batch No" sortKey="batch" sortState={productionSort} onSort={(k, d) => setProductionSort(prev => nextSortState(prev, k, d))} defaultDir="asc" />
                            <SortableTh label="Product Name" sortKey="product" sortState={productionSort} onSort={(k, d) => setProductionSort(prev => nextSortState(prev, k, d))} defaultDir="asc" />
                            <SortableTh label="Consumed" sortKey="qty" sortState={productionSort} onSort={(k, d) => setProductionSort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                            <SortableTh label="Lot Taken" sortKey="lot" sortState={productionSort} onSort={(k, d) => setProductionSort(prev => nextSortState(prev, k, d))} defaultDir="asc" />
                            <SortableTh label="Rate" sortKey="rate" sortState={productionSort} onSort={(k, d) => setProductionSort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                            <SortableTh label="Total" sortKey="amount" sortState={productionSort} onSort={(k, d) => setProductionSort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-sans">
                          {filteredProduction.length === 0 ? (
                            <tr>
                              <td colSpan={7} className="py-6 text-center text-slate-400 italic text-[11px]">
                                {productionSearch ? 'No production rows match filter' : 'No production batches recorded for this material'}
                              </td>
                            </tr>
                          ) : (
                            filteredProduction.map((u, idx) => (
                              <tr key={u.id || idx} className="hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 transition-colors">
                                <td className="py-1.5 px-2 font-mono text-slate-500 whitespace-nowrap">
                                  {formatDate(u.date)}
                                </td>
                                <td className="py-1.5 px-2 font-mono whitespace-nowrap">
                                  <a
                                    href={`/production/standard?search=${encodeURIComponent(u.batchNumber || u.batchReferenceNo || '')}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-0.5 font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-800 hover:underline cursor-pointer"
                                    title="Open Production Batch in Standard Production (Opens in new tab)"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    <span>{u.batchNumber || u.batchReferenceNo || 'Batch'}</span>
                                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                  </a>
                                </td>
                                <td className="py-1.5 px-2 max-w-[140px]">
                                  <div className="flex items-center gap-1 min-w-0">
                                    <span
                                      className="font-semibold text-slate-800 dark:text-slate-200 truncate"
                                      onMouseEnter={(e) => showHoverTooltip(`${u.productOnlyName || u.productName}${u.dayLabel ? ` (${u.dayLabel})` : ''}`, e)}
                                      onMouseLeave={() => setHoverTooltip(null)}
                                      title={u.productOnlyName || u.productName}
                                    >
                                      {u.productOnlyName || u.productName || 'Finished Product'}
                                    </span>
                                    {u.dayLabel && (
                                      <span className="px-1 py-0.2 rounded text-[8.5px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                                        {u.dayLabel}
                                      </span>
                                    )}
                                  </div>
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                                  {u.actualUsedQty} {baseUom}
                                </td>
                                <td className="py-1.5 px-2 font-mono whitespace-nowrap">
                                  <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                    {u.batchNoTakenFrom || u.internalBatchNo || 'Primary RM Batch'}
                                  </span>
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                                  ₹{Number(u.poRate || u.unitCost || costPrice).toFixed(2)}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-black text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                                  {formatINR(u.calculatedPrice || u.totalCost)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 px-2.5 py-1 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[10px] font-mono shrink-0">
                      <span className="font-bold text-slate-500 uppercase">Total Consumed:</span>
                      <div className="flex items-center gap-2.5">
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          {productionSearch ? `${productionFilteredQty} / ${summary?.totalConsumedQty || 0}` : (summary?.totalConsumedQty ?? productionFilteredQty)} {baseUom}
                        </span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {formatINR(productionSearch ? productionFilteredAmt : (summary?.totalConsumedCost ?? productionFilteredAmt))}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* PANEL 4: ITEMS OF SAME CATEGORY */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden flex flex-col min-h-0 border-t-2 border-t-indigo-500">
                    <div className="bg-gradient-to-r from-slate-50 via-indigo-50/50 to-slate-50 dark:from-slate-900 dark:via-indigo-950/30 dark:to-slate-900 px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                        <span className="font-black text-[11px] text-slate-900 dark:text-white uppercase tracking-wider whitespace-nowrap">
                          Items of Same Category
                        </span>
                        <span className="px-1.5 py-0.2 rounded-full text-[9.5px] font-mono font-bold bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 whitespace-nowrap">
                          {filteredCategoryItems.length}{categorySearch ? `/${categoryItems.length}` : ''} items
                        </span>
                      </div>
                      <PanelSearchInput
                        value={categorySearch}
                        onChange={setCategorySearch}
                        placeholder="Search code or item..."
                        accentClass="focus-within:border-indigo-400"
                      />
                    </div>

                    <div className="flex-1 min-h-0 overflow-auto">
                      <table className="w-full text-[11px] border-collapse">
                        <thead className="bg-slate-50 dark:bg-slate-950/90 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] font-bold uppercase sticky top-0 z-10 backdrop-blur-xs">
                          <tr>
                            <SortableTh label="Item Name" sortKey="name" sortState={categorySort} onSort={(k, d) => setCategorySort(prev => nextSortState(prev, k, d))} defaultDir="asc" />
                            <SortableTh label="Quantity" sortKey="qty" sortState={categorySort} onSort={(k, d) => setCategorySort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                            <SortableTh label="Cost / Unit" sortKey="cost" sortState={categorySort} onSort={(k, d) => setCategorySort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                            <SortableTh label="Stock Value" sortKey="value" sortState={categorySort} onSort={(k, d) => setCategorySort(prev => nextSortState(prev, k, d))} defaultDir="desc" align="right" />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-sans">
                          {filteredCategoryItems.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="py-6 text-center text-slate-400 italic text-[11px]">
                                {categorySearch ? 'No category items match filter' : 'No other items in this category'}
                              </td>
                            </tr>
                          ) : (
                            filteredCategoryItems.map((ci) => (
                              <tr
                                key={ci.id}
                                onClick={() => handleSwitchMaterial(ci.id)}
                                className="hover:bg-indigo-50/70 dark:hover:bg-indigo-950/50 cursor-pointer transition-colors group"
                                title={`Click to switch Stock Query to ${ci.name}`}
                              >
                                <td className="py-1.5 px-2 max-w-[190px] truncate">
                                  <span className="font-mono text-[9.5px] font-bold text-indigo-500 dark:text-indigo-400 mr-1.5">[{ci.code}]</span>
                                  <span
                                    className="font-semibold text-slate-800 dark:text-slate-200 group-hover:text-indigo-600 dark:group-hover:text-indigo-400"
                                    onMouseEnter={(e) => showHoverTooltip(`[${ci.code}] ${ci.name}`, e)}
                                    onMouseLeave={() => setHoverTooltip(null)}
                                  >
                                    {ci.name}
                                  </span>
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-900 dark:text-slate-100 whitespace-nowrap tabular-nums">
                                  {ci.quantity} {ci.uom}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                                  ₹{Number(ci.cost || 0).toFixed(2)}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                                  {formatINR(ci.totalValue)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 px-2.5 py-1 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[10px] text-slate-500 shrink-0">
                      <span className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-medium">
                        <Sparkles className="w-2.5 h-2.5" /> Click any item to switch view
                      </span>
                      <span className="font-mono font-bold text-amber-600 dark:text-amber-400">F4 Switch</span>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* =========================================================
            BOTTOM COMMAND & SHORTCUT FOOTER
        ========================================================= */}
        <footer className="bg-slate-900 border-t border-slate-800 text-slate-300 px-3 sm:px-4 py-1 flex items-center justify-between text-[10px] sm:text-[11px] font-mono shrink-0 h-7 select-none">
          <div className="flex items-center gap-2.5 sm:gap-5">
            <span className="flex items-center gap-1 hover:text-white cursor-pointer" onClick={onClose}>
              <strong className="text-amber-300 font-bold">Esc:</strong> Close
            </span>
            <span
              className="flex items-center gap-1 hover:text-white cursor-pointer"
              onClick={() => onOpenHistory && onOpenHistory(selectedId)}
            >
              <strong className="text-amber-300 font-bold">H:</strong> <span className="hidden xs:inline">Full</span> History
            </span>
            <span className="hidden sm:flex items-center gap-1 cursor-pointer hover:text-white" onClick={() => setIsSearchOpen(true)}>
              <strong className="text-amber-300 font-bold">F4:</strong> Switch
            </span>
            <span className="hidden md:flex items-center gap-1 cursor-pointer hover:text-white" onClick={() => triggerScopedPrint('rm-stock-query')}>
              <strong className="text-amber-300 font-bold">Ctrl+P:</strong> Print
            </span>
          </div>

          <div className="text-[10px] text-slate-400 flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
            <span className="truncate max-w-[140px] sm:max-w-none">
              Synced • <strong className="font-mono text-amber-300">{material?.code || selectedId}</strong>
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
