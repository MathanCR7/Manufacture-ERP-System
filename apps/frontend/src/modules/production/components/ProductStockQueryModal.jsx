import { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import { usePrintScope, triggerScopedPrint } from '@/utils/printTarget';
import {
  formatShortName,
  sortTableRows,
  nextSortState,
  matchesSearchQuery,
  isProductionBatchCompleted,
  buildProductionRedirectUrl,
} from '@/utils/stockQueryTableUtils';
import { SortableTh, PanelSearchInput } from '@/components/common/StockQueryTableControls';
import {
  X,
  Clock,
  Printer,
  FileSpreadsheet,
  Layers,
  AlertTriangle,
  RefreshCw,
  Search,
  ExternalLink,
  Sparkles,
  Boxes,
  Factory,
  ShoppingCart,
  Check,
} from 'lucide-react';
import * as XLSX from 'xlsx';

const formatINR = (val) =>
  '₹' +
  Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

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

const getStatusBadgeClasses = (status) => {
  const s = String(status || '').toUpperCase();
  if (s === 'COMPLETED' || s === 'QC_PASSED' || s === 'FINISHED') {
    return 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800';
  }
  if (s.includes('PROGRESS')) {
    return 'bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800';
  }
  if (s.includes('PAUS')) {
    return 'bg-purple-50 dark:bg-purple-950/70 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-800';
  }
  if (s.includes('CANCEL') || s.includes('REJECT')) {
    return 'bg-rose-50 dark:bg-rose-950/70 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800';
  }
  return 'bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-800';
};

export default function ProductStockQueryModal({
  productId,
  isOpen,
  onClose,
  onOpenHistory,
  onSelectProduct,
  allProducts = [],
}) {
  const navigate = useNavigate();

  const [switchedSelection, setSwitchedSelection] = useState(null);
  const selectedId =
    switchedSelection && switchedSelection.basePropId === productId
      ? switchedSelection.id
      : productId;

  const [itemSearchTerm, setItemSearchTerm] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [bottomTab, setBottomTab] = useState('bom'); // 'waiting' | 'bom' | 'returns' | 'batches'
  const [bomViewMode, setBomViewMode] = useState('summary'); // 'summary' | 'batchwise'
  const [activeMobileTab, setActiveMobileTab] = useState('all'); // 'all' | 'production' | 'sales' | 'details' | 'same_category'
  const [hoverTooltip, setHoverTooltip] = useState(null); // { text, x, y }

  // Per-panel search (auto-isolated per selectedId)
  const [panelFilters, setPanelFilters] = useState({
    targetId: null,
    production: '',
    sales: '',
    waiting: '',
    bom: '',
    batchWiseRm: '',
    returns: '',
    batchesQc: '',
    category: '',
  });

  const productionSearch = panelFilters.targetId === selectedId ? panelFilters.production : '';
  const salesSearch = panelFilters.targetId === selectedId ? panelFilters.sales : '';
  const waitingSearch = panelFilters.targetId === selectedId ? panelFilters.waiting : '';
  const bomSearch = panelFilters.targetId === selectedId ? panelFilters.bom : '';
  const batchWiseRmSearch = panelFilters.targetId === selectedId ? panelFilters.batchWiseRm : '';
  const returnsSearch = panelFilters.targetId === selectedId ? panelFilters.returns : '';
  const batchesQcSearch = panelFilters.targetId === selectedId ? panelFilters.batchesQc : '';
  const categorySearch = panelFilters.targetId === selectedId ? panelFilters.category : '';

  const updatePanelFilter = useCallback(
    (field, value) => {
      setPanelFilters((prev) => ({
        ...(prev.targetId === selectedId
          ? prev
          : {
              targetId: selectedId,
              production: '',
              sales: '',
              waiting: '',
              bom: '',
              batchWiseRm: '',
              returns: '',
              batchesQc: '',
              category: '',
            }),
        targetId: selectedId,
        [field]: value,
      }));
    },
    [selectedId]
  );

  const setProductionSearch = useCallback((v) => updatePanelFilter('production', v), [updatePanelFilter]);
  const setSalesSearch = useCallback((v) => updatePanelFilter('sales', v), [updatePanelFilter]);
  const setWaitingSearch = useCallback((v) => updatePanelFilter('waiting', v), [updatePanelFilter]);
  const setBomSearch = useCallback((v) => updatePanelFilter('bom', v), [updatePanelFilter]);
  const setBatchWiseRmSearch = useCallback((v) => updatePanelFilter('batchWiseRm', v), [updatePanelFilter]);
  const setReturnsSearch = useCallback((v) => updatePanelFilter('returns', v), [updatePanelFilter]);
  const setBatchesQcSearch = useCallback((v) => updatePanelFilter('batchesQc', v), [updatePanelFilter]);
  const setCategorySearch = useCallback((v) => updatePanelFilter('category', v), [updatePanelFilter]);

  // Per-table sort states
  const [productionSort, setProductionSort] = useState({ key: 'prodNo', dir: 'desc' });
  const [salesSort, setSalesSort] = useState({ key: 'date', dir: 'desc' });
  const [waitingSort, setWaitingSort] = useState({ key: 'docRef', dir: 'desc' });
  const [bomSort, setBomSort] = useState({ key: 'totalCost', dir: 'desc' });
  const [batchWiseRmSort, setBatchWiseRmSort] = useState({ key: 'date', dir: 'desc' });
  const [returnsSort, setReturnsSort] = useState({ key: 'date', dir: 'desc' });
  const [batchesQcSort, setBatchesQcSort] = useState({ key: 'prodNo', dir: 'desc' });
  const [categorySort, setCategorySort] = useState({ key: 'stock', dir: 'desc' });

  // Isolate print target while Stock Query is open
  usePrintScope('stock-query', Boolean(isOpen));

  // Keyboard shortcuts: Esc to close, H for history, Ctrl+P for print, F4 to search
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
        triggerScopedPrint('stock-query');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onOpenHistory, selectedId, isSearchOpen]);

  // Fetch live full product stock query data
  const { data, isLoading, refetch } = useQuery({
    queryKey: ['product-stock-query', selectedId],
    queryFn: async () => {
      if (!selectedId) return null;
      const res = await api.get(`/products/stock/${selectedId}/history`);
      return res.data;
    },
    enabled: !!selectedId && isOpen,
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  // Fetch live company tax & profile details
  const { data: taxSettings } = useQuery({
    queryKey: ['setup-tax-settings'],
    queryFn: async () => {
      const res = await api.get('/setup/tax');
      return res.data;
    },
    staleTime: 5 * 60 * 1000,
  });

  const liveCompanyName = taxSettings?.companyName?.trim() || 'MANUFACTURING ERP';

  // Dynamic Financial Year (e.g. 2026-2027)
  const financialYear = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const startYear = month >= 3 ? year : year - 1;
    return `${startYear}-${startYear + 1}`;
  }, []);

  const product = data?.product;
  const costing = data?.costingSummary;
  const batches = useMemo(() => data?.batches ?? [], [data?.batches]);
  const orders = useMemo(() => data?.orders ?? [], [data?.orders]);
  const waitingOrders = useMemo(() => data?.waitingOrders ?? [], [data?.waitingOrders]);
  const bom = useMemo(() => data?.bom ?? [], [data?.bom]);
  const actualRawMaterials = useMemo(() => data?.actualRawMaterials ?? [], [data?.actualRawMaterials]);
  const batchWiseRM = useMemo(() => data?.batchWiseRM ?? [], [data?.batchWiseRM]);
  const returns = useMemo(() => data?.returns ?? [], [data?.returns]);
  const categoryProducts = useMemo(() => data?.categoryProducts ?? [], [data?.categoryProducts]);

  // Effective RM items to display in the BOM tab
  const displayRMList = useMemo(() => {
    if (bom.length > 0) return bom;
    if (actualRawMaterials.length > 0) return actualRawMaterials;
    return [];
  }, [bom, actualRawMaterials]);

  const baseUom = product?.unit || 'pcs';
  const currentQty = Number(product?.currentStock || 0);

  // Cost & Valuation Calculations
  const costPrice =
    costing?.avgCostPrice ??
    (displayRMList.reduce((s, b) => s + Number(b.totalCost || 0), 0) ||
      Number(product?.salePrice || 0) * 0.7);
  const standardCost = costing?.standardCost ?? costPrice;
  const sellingPrice = Number(product?.salePrice || 0);
  const closingValue = costing?.closingValue ?? currentQty * costPrice;

  // 1. ALL Production Receipts (untruncated) + Filter & Sort
  const filteredProduction = useMemo(() => {
    const filtered = batches.filter((b) =>
      matchesSearchQuery(productionSearch, [
        b.referenceNo,
        b.rawReferenceNo,
        b.batchNo,
        b.serialNo,
        b.productionType,
        b.actualOutput,
        b.unit,
        b.status,
      ])
    );
    return sortTableRows(filtered, productionSort, {
      prodNo: (b) => b.referenceNo || b.rawReferenceNo || b.batchNo || '',
      actualOutput: (b) => Number(b.actualOutput ?? b.quantity ?? 0),
      unitCost: (b) => Number(b.unitCost || costPrice || 0),
      grandTotal: (b) =>
        Number(
          b.grandTotal ||
            b.totalCost ||
            Number(b.actualOutput ?? b.quantity ?? 0) * Number(b.unitCost || costPrice || 0)
        ),
      status: (b) => b.status || '',
    });
  }, [batches, productionSearch, productionSort, costPrice]);

  // 2. ALL Converted Invoice Sales (untruncated) + Filter & Sort
  const filteredOrders = useMemo(() => {
    const filtered = orders.filter((o) =>
      matchesSearchQuery(salesSearch, [
        o.customerName,
        o.docNo,
        o.referenceNo,
        o.hsnCode,
        o.orderType,
        o.stageLabel,
        formatDate(o.orderDate),
        o.orderedQty,
        o.subtotal,
      ])
    );
    return sortTableRows(filtered, salesSort, {
      date: (o) => new Date(o.orderDate || 0),
      party: (o) => `${o.customerName || ''} ${o.docNo || o.referenceNo || ''}`,
      qty: (o) => Number(o.orderedQty || 0),
      rate: (o) => Number(o.unitPrice || 0),
      type: (o) => `${o.orderType || ''} ${o.stageLabel || ''}`,
      amount: (o) => Number(o.subtotal || 0),
    });
  }, [orders, salesSearch, salesSort]);

  // 3a. Waiting List QT/SO + Filter & Sort
  const filteredWaitingOrders = useMemo(() => {
    const filtered = waitingOrders.filter((w) =>
      matchesSearchQuery(waitingSearch, [
        w.docNo,
        w.referenceNo,
        w.orderType,
        w.customerName,
        w.status,
        formatDate(w.deliveryDate),
        w.orderedQty,
      ])
    );
    return sortTableRows(filtered, waitingSort, {
      docRef: (w) => w.docNo || w.referenceNo || '',
      stage: (w) => w.orderType || w.stageBadge || '',
      customer: (w) => w.customerName || '',
      qty: (w) => Number(w.orderedQty || 0),
      amount: (w) => Number(w.subtotal || 0),
      delivery: (w) => new Date(w.deliveryDate || w.orderDate || 0),
    });
  }, [waitingOrders, waitingSearch, waitingSort]);

  // 3b. Raw Material Used (Summary) + Filter & Sort
  const filteredBomSummary = useMemo(() => {
    const filtered = displayRMList.filter((r) =>
      matchesSearchQuery(bomSearch, [r.rmCode, r.rmName, r.rmUnit, r.consumptionPerUnit, r.totalCost])
    );
    return sortTableRows(filtered, bomSort, {
      rm: (r) => `${r.rmCode || ''} ${r.rmName || ''}`,
      consumption: (r) => Number(r.consumptionPerUnit || 0),
      price: (r) => Number(r.unitPrice || 0),
      totalCost: (r) => Number(r.totalCost || 0),
      stock: (r) => Number(r.currentStock || 0),
    });
  }, [displayRMList, bomSearch, bomSort]);

  // 3c. Raw Material Used (Batch-Wise Amount) + Filter & Sort
  const filteredBatchWiseRM = useMemo(() => {
    const filtered = batchWiseRM.filter((u) =>
      matchesSearchQuery(batchWiseRmSearch, [
        u.referenceNo,
        u.batchNo,
        u.rmCode,
        u.rmName,
        u.shift,
        u.batchStatus,
        formatDate(u.batchDate),
        u.consumedQty,
      ])
    );
    return sortTableRows(filtered, batchWiseRmSort, {
      batchRef: (u) => `${u.referenceNo || u.batchNo || ''} ${u.dayNo || ''}`,
      date: (u) => new Date(u.batchDate || 0),
      rm: (u) => `${u.rmCode || ''} ${u.rmName || ''}`,
      qty: (u) => Number(u.consumedQty || 0),
      unitCost: (u) => Number(u.unitPrice || 0),
      amount: (u) => Number(u.totalCost || 0),
      status: (u) => u.batchStatus || '',
    });
  }, [batchWiseRM, batchWiseRmSearch, batchWiseRmSort]);

  // 3d. Sales Returns + Filter & Sort
  const filteredReturns = useMemo(() => {
    const filtered = returns.filter((r) =>
      matchesSearchQuery(returnsSearch, [
        r.referenceNo,
        r.customerName,
        r.condition,
        r.reason,
        r.status,
        formatDate(r.returnDate),
        r.quantity,
      ])
    );
    return sortTableRows(filtered, returnsSort, {
      date: (r) => new Date(r.returnDate || 0),
      returnNo: (r) => r.referenceNo || '',
      customer: (r) => r.customerName || '',
      qty: (r) => Number(r.quantity || 0),
      reason: (r) => `${r.condition || ''} ${r.reason || ''}`,
      status: (r) => r.status || '',
    });
  }, [returns, returnsSearch, returnsSort]);

  // 3e. Batches & QC Tab + Filter & Sort
  const filteredBatchesQc = useMemo(() => {
    const filtered = batches.filter((b) =>
      matchesSearchQuery(batchesQcSearch, [
        b.referenceNo,
        b.rawReferenceNo,
        b.batchNo,
        b.qcStatus,
        b.status,
        b.productionType,
        b.actualOutput,
      ])
    );
    return sortTableRows(filtered, batchesQcSort, {
      prodNo: (b) => b.referenceNo || b.rawReferenceNo || b.batchNo || '',
      actualOutput: (b) => Number(b.actualOutput ?? b.quantity ?? 0),
      qcStatus: (b) => b.qcStatus || '',
      unitCost: (b) => Number(b.unitCost || costPrice || 0),
      status: (b) => b.status || '',
    });
  }, [batches, batchesQcSearch, batchesQcSort, costPrice]);

  // 4. Items of Same Category + Filter & Sort
  const filteredCategoryProducts = useMemo(() => {
    const filtered = categoryProducts.filter((item) =>
      matchesSearchQuery(categorySearch, [
        item.code,
        item.name,
        item.subcategory,
        item.currentStock,
        item.unit,
        item.salePrice,
      ])
    );
    return sortTableRows(filtered, categorySort, {
      name: (item) => `${item.name || ''} ${item.code || ''}`,
      stock: (item) => Number(item.currentStock || 0),
      price: (item) => Number(item.salePrice || 0),
    });
  }, [categoryProducts, categorySearch, categorySort]);

  // Filtered Products for quick switch dropdown [F4]
  const filteredProducts = useMemo(() => {
    if (!itemSearchTerm.trim()) return allProducts.slice(0, 15);
    return fuzzyFilterAndSort(allProducts, itemSearchTerm, (p) => [p.name, p.code]).slice(0, 15);
  }, [allProducts, itemSearchTerm]);

  const handleSwitchProduct = useCallback(
    (targetId) => {
      setSwitchedSelection({ basePropId: productId, id: targetId });
      setIsSearchOpen(false);
      setItemSearchTerm('');
      setHoverTooltip(null);
      if (onSelectProduct) {
        onSelectProduct(targetId);
      }
    },
    [productId, onSelectProduct]
  );

  // Smart Production No Redirect: CleanSheet when completed, FloorCockpit when not completed
  const handleBatchLinkClick = useCallback(
    (e, batchObj) => {
      const targetUrl = buildProductionRedirectUrl(batchObj);
      if (!targetUrl) return;
      if (e && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
        e.preventDefault();
        navigate(targetUrl);
        onClose();
      }
    },
    [navigate, onClose]
  );

  const getSalesOrderUrl = (o) => {
    if (o.orderId) return `/sales/list?id=${encodeURIComponent(o.orderId)}`;
    if (o.referenceNo || o.docNo) return `/sales/list?search=${encodeURIComponent(o.docNo || o.referenceNo)}`;
    return '/sales/list';
  };

  const handleOrderLinkClick = useCallback(
    (e, o) => {
      const url = getSalesOrderUrl(o);
      if (e && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
        e.preventDefault();
        navigate(url);
        onClose();
      }
    },
    [navigate, onClose]
  );

  const handleRawMaterialLinkClick = useCallback(
    (e, rmId) => {
      if (!rmId) return;
      if (e && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
        e.preventDefault();
        navigate(`/rm/stock?rmId=${encodeURIComponent(rmId)}`);
        onClose();
      }
    },
    [navigate, onClose]
  );

  const handleReturnLinkClick = useCallback(
    (e) => {
      if (e && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.button === 0) {
        e.preventDefault();
        navigate('/sales/returns');
        onClose();
      }
    },
    [navigate, onClose]
  );

  const showHoverTooltip = (text, e) => {
    if (!text) return;
    const rect = e.currentTarget.getBoundingClientRect();
    setHoverTooltip({
      text,
      x: Math.min(rect.left, window.innerWidth - 280),
      y: rect.bottom + 6,
    });
  };

  // Filtered totals
  const filteredInflowQty = useMemo(
    () =>
      Number(
        filteredProduction
          .reduce(
            (sum, b) =>
              sum + Number(b.actualOutput !== null && b.actualOutput !== undefined ? b.actualOutput : b.quantity || 0),
            0
          )
          .toFixed(4)
      ),
    [filteredProduction]
  );

  const filteredInflowAmt = useMemo(
    () =>
      Number(
        filteredProduction
          .reduce(
            (sum, b) =>
              sum +
              (Number(b.grandTotal || b.totalCost || 0) ||
                Number(b.actualOutput || b.quantity || 0) * Number(b.unitCost || costPrice)),
            0
          )
          .toFixed(2)
      ),
    [filteredProduction, costPrice]
  );

  const filteredOutflowQty = useMemo(
    () => Number(filteredOrders.reduce((sum, o) => sum + Number(o.orderedQty || 0), 0).toFixed(4)),
    [filteredOrders]
  );

  const filteredOutflowAmt = useMemo(
    () => Number(filteredOrders.reduce((sum, o) => sum + Number(o.subtotal || 0), 0).toFixed(2)),
    [filteredOrders]
  );

  const totalWaitingQty = useMemo(
    () => Number(waitingOrders.reduce((sum, o) => sum + Number(o.orderedQty || 0), 0).toFixed(4)),
    [waitingOrders]
  );

  const totalWaitingAmt = useMemo(
    () => Number(waitingOrders.reduce((sum, o) => sum + Number(o.subtotal || 0), 0).toFixed(2)),
    [waitingOrders]
  );

  const lastProduction = costing?.lastProduction || batches[0] || null;
  const lastSale = costing?.lastSale || orders[0] || null;

  // Current active bottom-tab search binding
  const bottomSearchMeta = useMemo(() => {
    if (bottomTab === 'waiting') {
      return { value: waitingSearch, onChange: setWaitingSearch, placeholder: 'Search QT/SO, customer...' };
    }
    if (bottomTab === 'bom') {
      return bomViewMode === 'batchwise'
        ? { value: batchWiseRmSearch, onChange: setBatchWiseRmSearch, placeholder: 'Search batch, RM...' }
        : { value: bomSearch, onChange: setBomSearch, placeholder: 'Search RM code or name...' };
    }
    if (bottomTab === 'returns') {
      return { value: returnsSearch, onChange: setReturnsSearch, placeholder: 'Search return no, customer...' };
    }
    return { value: batchesQcSearch, onChange: setBatchesQcSearch, placeholder: 'Search production no, QC...' };
  }, [
    bottomTab,
    bomViewMode,
    waitingSearch,
    setWaitingSearch,
    batchWiseRmSearch,
    setBatchWiseRmSearch,
    bomSearch,
    setBomSearch,
    returnsSearch,
    setReturnsSearch,
    batchesQcSearch,
    setBatchesQcSearch,
  ]);

  // Export to Excel Multi-Sheet Workbook
  const handleExportExcel = () => {
    if (!product) return;
    const wb = XLSX.utils.book_new();

    const overviewRows = [
      ['PRODUCT STOCK QUERY OVERVIEW', `${liveCompanyName} ${financialYear}`],
      ['Generated On', new Date().toLocaleString('en-IN')],
      [],
      ['Product Code', product.code],
      ['Product Name', product.name],
      [
        'Category / Group',
        typeof product.category === 'object' && product.category !== null
          ? product.category.name
          : product.category || 'Finished Goods',
      ],
      ['Subcategory', product.subcategory || '-'],
      ['HSN Code', product.hsnCode || '21050000'],
      ['UOM', baseUom],
      ['Current Stock', `${currentQty} ${baseUom}`],
      ['Closing Value', formatINR(closingValue)],
      ['Average Cost Price', formatINR(costPrice)],
      ['Standard Selling Price', formatINR(sellingPrice)],
      ['Reorder Point', `${product.reorderPoint || 0} ${baseUom}`],
      ['Stock Health Status', product.stockHealth],
      ['Stock Origin', 'Direct Warehouse Stock'],
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(overviewRows), 'Product Overview');

    const inflowRows = [
      ['Production No', 'Batch No', 'Type', 'Actual Yield', 'Unit', 'Yield %', 'Cost/Unit', 'Grand Total', 'Status'],
      ...filteredProduction.map((b) => [
        b.referenceNo || b.batchNo,
        b.batchNo,
        b.productionType || 'STANDARD',
        b.actualOutput,
        b.unit,
        `${b.yieldPercent}%`,
        b.unitCost,
        b.grandTotal || b.totalCost,
        b.status,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(inflowRows), 'Production Inflow');

    const salesRows = [
      ['Date', 'Customer Name', 'Invoice / Ref No', 'HSN', 'Tax Rate', 'Quantity', 'Rate (INR)', 'Subtotal (INR)', 'Stock Source', 'Status'],
      ...filteredOrders.map((o) => [
        formatDate(o.orderDate),
        o.customerName,
        o.referenceNo || o.docNo,
        o.hsnCode || '21050000',
        `${o.gstRate}%`,
        o.orderedQty,
        o.unitPrice,
        o.subtotal,
        o.sourceStock || 'Direct Warehouse Stock',
        o.status,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(salesRows), 'Invoices Outflow');

    const waitingRows = [
      ['Date', 'Customer Name', 'Doc No', 'Type', 'Qty', 'Rate (INR)', 'Amount (INR)', 'Delivery Date', 'Status'],
      ...filteredWaitingOrders.map((w) => [
        formatDate(w.orderDate),
        w.customerName,
        w.docNo || w.referenceNo,
        w.orderType,
        w.orderedQty,
        w.unitPrice,
        w.subtotal,
        formatDate(w.deliveryDate),
        w.status,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(waitingRows), 'Waiting List (QT-SO)');

    const bomRows = [
      ['RM Code', 'Raw Material Name', 'Consumption / Unit', 'RM Unit', 'Unit Price (INR)', 'Total RM Cost (INR)', 'Current Stock Available'],
      ...filteredBomSummary.map((r) => [
        r.rmCode,
        r.rmName,
        r.consumptionPerUnit,
        r.rmUnit,
        r.unitPrice,
        r.totalCost,
        r.currentStock,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(bomRows), 'Raw Material Used');

    const returnRows = [
      ['Return Date', 'Return Ref No', 'Customer Name', 'Quantity', 'Unit', 'Condition', 'Refund Amount', 'Reason', 'Status'],
      ...filteredReturns.map((r) => [
        formatDate(r.returnDate),
        r.referenceNo,
        r.customerName,
        r.quantity,
        r.unit,
        r.condition || 'Restocked',
        r.refundAmount || 0,
        r.reason,
        r.status,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(returnRows), 'Customer Returns');

    const sameCategoryRows = [
      ['Product Code', 'Product Name', 'Subcategory', 'In Stock', 'Unit', 'Sale Price (INR)'],
      ...filteredCategoryProducts.map((item) => [
        item.code,
        item.name,
        item.subcategory || '-',
        item.currentStock,
        item.unit,
        item.salePrice,
      ]),
    ];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sameCategoryRows), 'Same Category');

    XLSX.writeFile(wb, `StockQuery_${product.code}_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (!isOpen) return null;

  // Reusable Production No clickable link (CleanSheet if completed, FloorCockpit otherwise)
  const renderProductionNoLink = (batchObj, { compact = false } = {}) => {
    const label = batchObj.referenceNo || batchObj.batchNo || 'PROD';
    const targetUrl = buildProductionRedirectUrl(batchObj);
    const completed = isProductionBatchCompleted(batchObj.status ?? batchObj.batchStatus);
    const viewLabel = completed ? 'CleanSheet' : 'Floor Cockpit';
    return (
      <div className="flex flex-col gap-0.5 min-w-0">
        <div className="flex items-center gap-1.5 flex-wrap">
          <a
            href={targetUrl || '#'}
            onClick={(e) => handleBatchLinkClick(e, batchObj)}
            title={`Click to open ${viewLabel} for ${label} (${batchObj.productionType || 'STANDARD'})`}
            className={`inline-flex items-center gap-1 font-mono font-bold transition-colors hover:underline cursor-pointer ${
              completed
                ? 'text-indigo-700 dark:text-indigo-300 hover:text-indigo-900 dark:hover:text-indigo-200'
                : 'text-amber-700 dark:text-amber-300 hover:text-amber-900 dark:hover:text-amber-200'
            }`}
          >
            <span>{label}</span>
            <ExternalLink className="w-3 h-3 shrink-0" />
          </a>
          <span
            className={`px-1.5 py-0.2 rounded text-[8.5px] font-bold uppercase font-sans border ${
              completed
                ? 'bg-emerald-50 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                : 'bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
            }`}
          >
            {viewLabel}
          </span>
        </div>
        {!compact && (
          <div className="flex items-center gap-1.5 flex-wrap">
            {batchObj.batchNo && batchObj.batchNo !== batchObj.referenceNo && (
              <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
                {batchObj.batchNo}
              </span>
            )}
            {batchObj.serialNo && (
              <span className="text-[9px] font-mono text-slate-400">{batchObj.serialNo}</span>
            )}
            <span
              className={`px-1 py-0.2 rounded text-[8.5px] font-bold uppercase font-sans ${
                String(batchObj.productionType || '').toUpperCase().includes('ORDER')
                  ? 'bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300'
                  : 'bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
              }`}
            >
              {batchObj.productionType || 'STANDARD'}
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      data-print-root="true"
      className="fixed inset-0 z-[999] flex flex-col w-screen h-screen bg-slate-950/80 backdrop-blur-xs select-none overflow-hidden text-xs"
    >
      <div
        className="w-full h-full flex flex-col bg-slate-100 dark:bg-slate-950 font-sans text-slate-800 dark:text-slate-100 overflow-hidden shadow-2xl"
        role="dialog"
        aria-modal="true"
      >
        {/* Instant Floating Tooltip (avoids table scroll clipping) */}
        {hoverTooltip && (
          <div
            className="fixed z-[1010] pointer-events-none px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold shadow-xl border border-slate-700 max-w-xs break-words animate-in fade-in duration-75"
            style={{ left: `${hoverTooltip.x}px`, top: `${hoverTooltip.y}px` }}
          >
            {hoverTooltip.text}
          </div>
        )}

        {/* =========================================================
            TOP COMMAND BAR
        ========================================================= */}
        <header className="no-print bg-gradient-to-r from-slate-900 via-slate-900 to-indigo-950 border-b border-slate-800 text-white px-2.5 sm:px-4 py-1.5 sm:py-2 flex items-center justify-between gap-1.5 sm:gap-2 shrink-0 min-h-10 shadow-sm z-30">
          {/* Left Title */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-md bg-gradient-to-br from-amber-500 to-orange-600 flex items-center justify-center text-slate-950 font-bold text-xs shadow-xs shrink-0">
              <Boxes className="w-3.5 h-3.5" />
            </div>
            <div className="flex items-baseline gap-1.5 truncate">
              <span className="text-[11px] sm:text-xs font-black uppercase tracking-wider text-amber-300 whitespace-nowrap">
                Product Stock Query
              </span>
              <span className="text-[10px] sm:text-[11px] text-slate-400 font-medium hidden md:inline truncate">
                • <strong className="text-slate-200 uppercase tracking-tight">{liveCompanyName} {financialYear}</strong>
              </span>
            </div>
          </div>

          {/* Center: Quick Product Switcher */}
          <div className="relative flex-1 sm:flex-none max-w-[210px] sm:max-w-xs mx-1">
            <button
              type="button"
              onClick={() => setIsSearchOpen((prev) => !prev)}
              className="w-full inline-flex items-center justify-between sm:justify-start gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 text-[10px] sm:text-[11px] font-semibold bg-slate-800/90 hover:bg-slate-800 text-slate-200 hover:text-white rounded-md border border-slate-700 transition-all cursor-pointer shadow-2xs hover:border-amber-400"
              title="Switch Product (F4)"
            >
              <div className="flex items-center gap-1 truncate min-w-0">
                <Search className="w-3 h-3 text-amber-400 shrink-0" />
                <span className="font-mono text-amber-300 font-bold text-[9px] sm:text-[10px] shrink-0">
                  [{product?.code || 'Select'}]
                </span>
                <span className="truncate text-left">{product?.name || 'Switch Product'}</span>
              </div>
              <kbd className="hidden lg:inline text-[9px] bg-slate-700 text-slate-300 px-1 rounded font-mono shrink-0 ml-1">
                F4
              </kbd>
            </button>

            {isSearchOpen && (
              <>
                <div
                  className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-2xs sm:hidden"
                  onClick={() => setIsSearchOpen(false)}
                />
                <div className="fixed sm:absolute inset-x-3 sm:inset-x-auto sm:right-0 top-12 sm:top-full mt-1.5 w-auto sm:w-96 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl sm:rounded-lg shadow-2xl z-50 p-2.5 text-slate-800 dark:text-slate-100 max-h-[80vh] flex flex-col">
                  <div className="flex items-center justify-between pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800 sm:hidden">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">Select Finished Product</span>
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
                      <button
                        type="button"
                        onClick={() => setItemSearchTerm('')}
                        className="text-slate-400 hover:text-slate-600"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div className="flex-1 overflow-y-auto max-h-60 sm:max-h-56 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                    {filteredProducts.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => handleSwitchProduct(p.id)}
                        className={`w-full text-left px-2.5 py-2 sm:py-1.5 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 rounded flex items-center justify-between transition-colors cursor-pointer ${
                          p.id === selectedId
                            ? 'bg-amber-50/90 dark:bg-amber-950/40 font-bold text-amber-700 dark:text-amber-300'
                            : ''
                        }`}
                      >
                        <div className="truncate mr-2 min-w-0">
                          <span className="font-mono text-[10px] text-amber-600 dark:text-amber-400 mr-1.5 font-bold">
                            [{p.code}]
                          </span>
                          <span className="truncate">{p.name}</span>
                          {p.subcategory && p.subcategory !== '-' && (
                            <span className="text-[10px] text-slate-400 ml-1">({p.subcategory})</span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono shrink-0">
                          {Number(p.currentStock || 0)} {p.unit || 'pcs'}
                        </span>
                      </button>
                    ))}
                    {filteredProducts.length === 0 && (
                      <div className="p-3 text-center text-xs text-slate-400">No products matched</div>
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
              onClick={() => onOpenHistory && selectedId && onOpenHistory(selectedId)}
              className="inline-flex items-center gap-1 px-2 sm:px-2.5 py-1 text-[10px] sm:text-[11px] font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-md transition-all shadow-xs cursor-pointer active:scale-95"
              title="Open Stock Ledger Audit Trail (H)"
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
              onClick={() => triggerScopedPrint('stock-query')}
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
              <RefreshCw className="w-8 h-8 text-amber-500 animate-spin mb-2" />
              <p className="text-xs font-semibold text-slate-500">
                Retrieving live finished goods stock ledger, production runs, and BOM...
              </p>
            </div>
          ) : !product ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center p-4 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 py-12">
              <AlertTriangle className="w-8 h-8 text-amber-500 mb-2" />
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Finished Product not found</p>
              <button
                type="button"
                onClick={() => refetch()}
                className="mt-2 text-xs text-indigo-600 underline cursor-pointer"
              >
                Retry Loading
              </button>
            </div>
          ) : (
            <>
              {/* =========================================================
                  MOBILE MASTER INFO CARD (< md)
              ========================================================= */}
              <div className="md:hidden bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl p-3 shadow-xs space-y-2.5 text-xs shrink-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/70 text-amber-700 dark:text-amber-300 border border-amber-200/80 dark:border-amber-800">
                    {product.code}
                  </span>
                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700">
                    ♦{' '}
                    {typeof product.category === 'object' && product.category !== null
                      ? product.category.name
                      : product.category || 'Finished Goods'}
                  </span>
                  {product.subcategory && product.subcategory !== '-' && (
                    <span className="text-[10px] font-bold text-indigo-600 dark:text-indigo-400">
                      {product.subcategory}
                    </span>
                  )}
                </div>

                <h2 className="text-sm font-black text-slate-900 dark:text-white leading-tight uppercase">
                  {product.name}
                </h2>

                <div className="grid grid-cols-2 gap-2">
                  <div className="p-2 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-800/50">
                    <span className="text-[9px] uppercase tracking-wider font-bold text-emerald-800 dark:text-emerald-400 block">
                      Closing Balance
                    </span>
                    <span
                      className={`font-mono font-black text-sm block mt-0.5 ${
                        currentQty <= 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-300'
                      }`}
                    >
                      {currentQty < 0 ? `(-)${Math.abs(currentQty)}` : currentQty} {baseUom}
                    </span>
                  </div>
                  <div className="p-2 rounded-lg bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200/80 dark:border-blue-800/50">
                    <span className="text-[9px] uppercase tracking-wider font-bold text-blue-800 dark:text-blue-400 block">
                      Closing Value
                    </span>
                    <span className="font-mono font-black text-sm text-blue-900 dark:text-blue-200 block mt-0.5">
                      {formatINR(closingValue)}
                    </span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-1.5 pt-1 text-[10px] font-mono">
                  <div className="bg-slate-50 dark:bg-slate-950 p-1.5 rounded border border-slate-200/60 dark:border-slate-800">
                    <span className="text-[9px] text-slate-400 font-sans block">Avg Cost</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">{formatINR(costPrice)}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-950 p-1.5 rounded border border-slate-200/60 dark:border-slate-800">
                    <span className="text-[9px] text-slate-400 font-sans block">Sale Price</span>
                    <span className="font-bold text-slate-800 dark:text-slate-200">{formatINR(sellingPrice)}</span>
                  </div>
                  <div className="bg-slate-50 dark:bg-slate-950 p-1.5 rounded border border-slate-200/60 dark:border-slate-800">
                    <span className="text-[9px] text-slate-400 font-sans block">Health</span>
                    <span className="font-bold text-amber-600 dark:text-amber-400">{product.stockHealth}</span>
                  </div>
                </div>
              </div>

              {/* =========================================================
                  DESKTOP MASTER SUMMARY BAR (>= md)
              ========================================================= */}
              <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden shrink-0 text-xs">
                <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-slate-800">
                  <div className="px-3.5 py-2 space-y-1">
                    <div className="flex items-baseline leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-semibold w-28 shrink-0">
                        Name
                      </span>
                      <span className="font-extrabold text-slate-900 dark:text-white truncate flex-1 text-xs uppercase tracking-wide">
                        : {product.name}
                      </span>
                    </div>
                    <div className="flex items-baseline leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-semibold w-28 shrink-0">
                        Group
                      </span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200 flex-1 truncate">
                        : ♦{' '}
                        {typeof product.category === 'object' && product.category !== null
                          ? product.category.name
                          : product.category || 'Finished Goods'}
                      </span>
                    </div>
                    <div className="flex items-baseline leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-semibold w-28 shrink-0">
                        Subcategory
                      </span>
                      <span className="font-bold text-indigo-600 dark:text-indigo-400 flex-1 truncate">
                        : {product.subcategory || '-'}
                      </span>
                    </div>
                    <div className="flex items-baseline leading-tight bg-emerald-50/90 dark:bg-emerald-950/40 px-2 py-1 rounded-lg border border-emerald-200/80 dark:border-emerald-800/40">
                      <span className="text-emerald-800 dark:text-emerald-300 font-extrabold text-[11px] w-26 shrink-0">
                        Closing Balance
                      </span>
                      <div className="flex-1 flex items-baseline justify-between gap-2">
                        <span
                          className={`font-mono font-black text-xs sm:text-sm ${
                            currentQty <= 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-300'
                          }`}
                        >
                          : {currentQty < 0 ? `(-)${Math.abs(currentQty)}` : currentQty} {baseUom}
                        </span>
                        <span className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono font-bold">
                          (Val: {formatINR(closingValue)})
                        </span>
                      </div>
                    </div>
                    <div className="flex items-baseline leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-semibold w-28 shrink-0">
                        Cost price
                      </span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200 flex-1">
                        : {formatINR(costPrice)} / {baseUom}
                        <span className="text-slate-400 text-[10px] font-sans ml-2">
                          • Std: {formatINR(standardCost)}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="px-3.5 py-2 space-y-1">
                    <div className="flex items-baseline leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-semibold w-36 shrink-0">
                        Part No. / Code
                      </span>
                      <span className="font-mono font-extrabold text-indigo-600 dark:text-amber-400 flex-1">
                        : {product.code}
                      </span>
                    </div>
                    <div className="flex items-baseline leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-semibold w-36 shrink-0">
                        HSN Code
                      </span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200 flex-1">
                        : {product.hsnCode || '21050000'}
                      </span>
                    </div>
                    <div className="flex items-baseline leading-tight bg-blue-50/90 dark:bg-blue-950/40 px-2 py-1 rounded-lg border border-blue-200/80 dark:border-blue-800/40">
                      <span className="text-blue-800 dark:text-blue-300 font-extrabold text-[11px] w-34 shrink-0">
                        Closing value
                      </span>
                      <span className="font-mono font-black text-xs sm:text-sm text-blue-900 dark:text-blue-200 flex-1">
                        : {formatINR(closingValue)}
                      </span>
                    </div>
                    <div className="flex items-baseline leading-tight">
                      <span className="text-slate-500 dark:text-slate-400 text-[11px] font-semibold w-36 shrink-0">
                        Standard selling price
                      </span>
                      <span className="font-mono font-bold text-slate-800 dark:text-slate-200 flex-1">
                        : {formatINR(sellingPrice)} / {baseUom}{' '}
                        <span className="text-slate-400 text-[10px] font-normal">
                          • GST ({product.gstPercent || 5}%)
                        </span>
                      </span>
                    </div>
                    <div className="flex items-baseline leading-tight text-[11px]">
                      <span className="text-slate-500 dark:text-slate-400 font-semibold w-36 shrink-0">
                        Reorder & Health
                      </span>
                      <span className="font-mono text-slate-700 dark:text-slate-300 flex-1 truncate">
                        : Min: {product.minLevel || 0} • Reorder: {product.reorderPoint || 0} •{' '}
                        <strong
                          className={`uppercase ${
                            product.stockHealth === 'OPTIMAL'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : product.stockHealth === 'LOW'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {product.stockHealth}
                        </strong>
                        <span className="text-emerald-600 dark:text-emerald-400 font-sans font-bold ml-2">
                          ✓ Direct Warehouse Stock
                        </span>
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* =========================================================
                  MOBILE NAVIGATION TABS (< lg)
              ========================================================= */}
              <div className="lg:hidden flex items-center gap-1 overflow-x-auto pb-0.5 shrink-0 scrollbar-none">
                {[
                  { id: 'all', label: 'All Panels' },
                  { id: 'production', label: `Production (${filteredProduction.length})` },
                  { id: 'sales', label: `Sales (${filteredOrders.length})` },
                  { id: 'details', label: 'BOM / QT / QC' },
                  { id: 'same_category', label: `Category (${filteredCategoryProducts.length})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveMobileTab(tab.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap transition-all shrink-0 cursor-pointer ${
                      activeMobileTab === tab.id
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* =========================================================
                  MOBILE & TABLET PANEL STACK (< lg)
              ========================================================= */}
              <div className="lg:hidden flex flex-col gap-2.5 pb-3">
                {/* 1. Mobile Production Receipts */}
                {(activeMobileTab === 'all' || activeMobileTab === 'production') && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden border-t-2 border-t-blue-500">
                    <div className="bg-gradient-to-r from-slate-50 via-blue-50/50 to-slate-50 dark:from-slate-900 dark:via-blue-950/30 dark:to-slate-900 px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                        <Factory className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                        Production Inflow ({filteredProduction.length})
                      </span>
                      <PanelSearchInput
                        value={productionSearch}
                        onChange={setProductionSearch}
                        placeholder="Search prod no, status..."
                        accentClass="focus-within:border-blue-400"
                      />
                    </div>
                    {filteredProduction.length === 0 ? (
                      <div className="p-6 text-center text-slate-400 italic text-xs">
                        {productionSearch ? 'No production runs match filter' : 'No manufacturing runs recorded'}
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredProduction.map((b, idx) => (
                          <div key={b.dayOutputId || b.id || idx} className="p-3 space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              {renderProductionNoLink(b)}
                              <span
                                className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase border shrink-0 ${getStatusBadgeClasses(
                                  b.status
                                )}`}
                              >
                                {b.status}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-xs font-mono pt-1 border-t border-slate-100 dark:border-slate-800">
                              <span className="font-black text-emerald-600 dark:text-emerald-400">
                                {b.actualOutput} {b.unit} ({b.yieldPercent}%)
                              </span>
                              <span className="text-slate-600 dark:text-slate-300">
                                {formatINR(b.unitCost || costPrice)}/{b.unit}
                              </span>
                              <span className="font-black text-slate-900 dark:text-white">
                                {formatINR(
                                  b.grandTotal || b.totalCost || b.actualOutput * (b.unitCost || costPrice)
                                )}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="bg-slate-50 dark:bg-slate-950 px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
                      <span className="font-bold text-slate-500 uppercase text-[10px]">Total Inflow:</span>
                      <span className="font-black text-slate-900 dark:text-white">
                        {filteredInflowQty} {baseUom} • {formatINR(filteredInflowAmt)}
                      </span>
                    </div>
                  </div>
                )}

                {/* 2. Mobile Sales Invoices */}
                {(activeMobileTab === 'all' || activeMobileTab === 'sales') && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden border-t-2 border-t-rose-500">
                    <div className="bg-gradient-to-r from-slate-50 via-rose-50/40 to-slate-50 dark:from-slate-900 dark:via-rose-950/25 dark:to-slate-900 px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                        <ShoppingCart className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
                        Sales Invoices ({filteredOrders.length})
                      </span>
                      <PanelSearchInput
                        value={salesSearch}
                        onChange={setSalesSearch}
                        placeholder="Search invoice, customer..."
                        accentClass="focus-within:border-rose-400"
                      />
                    </div>
                    {filteredOrders.length === 0 ? (
                      <div className="p-6 text-center text-slate-400 italic text-xs">
                        {salesSearch ? 'No invoices match filter' : 'No converted sales invoices recorded yet'}
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredOrders.map((o, idx) => (
                          <div key={o.id || idx} className="p-3 space-y-1">
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="font-bold text-slate-900 dark:text-white block truncate">
                                  {o.customerName}
                                </span>
                                <a
                                  href={getSalesOrderUrl(o)}
                                  onClick={(e) => handleOrderLinkClick(e, o)}
                                  className="inline-flex items-center gap-1 font-mono text-[10px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline"
                                >
                                  <span>{o.docNo || o.referenceNo}</span>
                                  <ExternalLink className="w-2.5 h-2.5" />
                                </a>
                              </div>
                              <span className="font-mono text-[10px] text-slate-500">{formatDate(o.orderDate)}</span>
                            </div>
                            <div className="flex items-center justify-between text-xs font-mono pt-1 border-t border-slate-100 dark:border-slate-800">
                              <span className="font-black text-rose-600 dark:text-rose-400">
                                {o.orderedQty} {o.unit}
                              </span>
                              <span className="text-slate-600 dark:text-slate-300">{formatINR(o.unitPrice)}</span>
                              <span className="font-black text-slate-900 dark:text-white">{formatINR(o.subtotal)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="bg-slate-50 dark:bg-slate-950 px-3 py-1.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-mono">
                      <span className="font-bold text-slate-500 uppercase text-[10px]">Total Outflow:</span>
                      <span className="font-black text-rose-600 dark:text-rose-400">
                        -{filteredOutflowQty} {baseUom} • {formatINR(filteredOutflowAmt)}
                      </span>
                    </div>
                  </div>
                )}

                {/* 3. Mobile BOM / QT / QC Tabs */}
                {(activeMobileTab === 'all' || activeMobileTab === 'details') && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden border-t-2 border-t-amber-500">
                    <div className="bg-slate-100 dark:bg-slate-950 px-2.5 py-2 border-b border-slate-200 dark:border-slate-800 flex flex-col gap-1.5">
                      <div className="flex items-center gap-1 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setBottomTab('waiting')}
                          className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                            bottomTab === 'waiting'
                              ? 'bg-yellow-400 text-yellow-950'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          QT/SO ({waitingOrders.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setBottomTab('bom')}
                          className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                            bottomTab === 'bom'
                              ? 'bg-amber-500 text-slate-950'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          RM Used ({displayRMList.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setBottomTab('returns')}
                          className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                            bottomTab === 'returns'
                              ? 'bg-rose-500 text-white'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Returns ({returns.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setBottomTab('batches')}
                          className={`px-2 py-1 rounded-md text-[10px] font-bold cursor-pointer ${
                            bottomTab === 'batches'
                              ? 'bg-blue-600 text-white'
                              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Batches & QC ({batches.length})
                        </button>
                      </div>
                      <PanelSearchInput
                        value={bottomSearchMeta.value}
                        onChange={bottomSearchMeta.onChange}
                        placeholder={bottomSearchMeta.placeholder}
                        accentClass="focus-within:border-amber-400"
                        className="w-full"
                      />
                    </div>
                    <div className="p-2 text-xs divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
                      {bottomTab === 'bom' &&
                        (filteredBomSummary.length === 0 ? (
                          <div className="p-4 text-center text-slate-400 italic">No raw materials matched</div>
                        ) : (
                          filteredBomSummary.map((r, i) => (
                            <div key={r.id || i} className="py-2 flex items-center justify-between gap-2">
                              <div className="min-w-0">
                                <span className="font-mono text-[10px] text-amber-600 font-bold mr-1">[{r.rmCode}]</span>
                                <span className="font-semibold">{r.rmName}</span>
                                <div className="text-[10px] text-slate-500 font-mono">
                                  {r.consumptionPerUnit} {r.rmUnit}/unit • {formatINR(r.totalCost)}
                                </div>
                              </div>
                              <a
                                href={`/rm/stock?rmId=${encodeURIComponent(r.rmId || r.id)}`}
                                onClick={(e) => handleRawMaterialLinkClick(e, r.rmId || r.id)}
                                className="text-indigo-600 dark:text-indigo-400 p-1"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          ))
                        ))}
                      {bottomTab === 'batches' &&
                        (filteredBatchesQc.length === 0 ? (
                          <div className="p-4 text-center text-slate-400 italic">No batches matched</div>
                        ) : (
                          filteredBatchesQc.map((b, i) => (
                            <div key={b.dayOutputId || b.id || i} className="py-2 space-y-1">
                              {renderProductionNoLink(b, { compact: true })}
                              <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                                <span>
                                  Yield: {b.actualOutput} {b.unit}
                                </span>
                                <span>QC: {b.qcStatus}</span>
                                <span>{b.status}</span>
                              </div>
                            </div>
                          ))
                        ))}
                      {bottomTab === 'waiting' &&
                        (filteredWaitingOrders.length === 0 ? (
                          <div className="p-4 text-center text-slate-400 italic">No pending QT/SO matched</div>
                        ) : (
                          filteredWaitingOrders.map((w, i) => (
                            <div key={w.id || i} className="py-2 flex items-center justify-between gap-2">
                              <div>
                                <a
                                  href={getSalesOrderUrl(w)}
                                  onClick={(e) => handleOrderLinkClick(e, w)}
                                  className="font-mono font-bold text-indigo-600 hover:underline"
                                >
                                  {w.docNo || w.referenceNo}
                                </a>
                                <div className="text-[10px] text-slate-500">{w.customerName}</div>
                              </div>
                              <span className="font-mono font-bold">
                                {w.orderedQty} {w.unit}
                              </span>
                            </div>
                          ))
                        ))}
                      {bottomTab === 'returns' &&
                        (filteredReturns.length === 0 ? (
                          <div className="p-4 text-center text-slate-400 italic">No returns matched</div>
                        ) : (
                          filteredReturns.map((r, i) => (
                            <div key={r.id || i} className="py-2 flex items-center justify-between gap-2">
                              <div>
                                <span className="font-mono font-bold text-amber-600">{r.referenceNo}</span>
                                <div className="text-[10px] text-slate-500">{r.customerName}</div>
                              </div>
                              <span className="font-mono font-bold text-rose-600">
                                +{r.quantity} {r.unit}
                              </span>
                            </div>
                          ))
                        ))}
                    </div>
                  </div>
                )}

                {/* 4. Mobile Items of Same Category */}
                {(activeMobileTab === 'all' || activeMobileTab === 'same_category') && (
                  <div className="bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden border-t-2 border-t-indigo-500">
                    <div className="bg-gradient-to-r from-slate-50 via-indigo-50/50 to-slate-50 dark:from-slate-900 dark:via-indigo-950/30 dark:to-slate-900 px-3 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                        Same Category ({filteredCategoryProducts.length})
                      </span>
                      <PanelSearchInput
                        value={categorySearch}
                        onChange={setCategorySearch}
                        placeholder="Filter items..."
                      />
                    </div>
                    {filteredCategoryProducts.length === 0 ? (
                      <div className="p-6 text-center text-slate-400 italic text-xs">
                        No other items in this category
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {filteredCategoryProducts.map((item) => (
                          <div
                            key={item.id}
                            onClick={() => handleSwitchProduct(item.id)}
                            className="p-3 flex items-center justify-between gap-2 hover:bg-indigo-50/70 dark:hover:bg-indigo-950/50 cursor-pointer transition-colors"
                          >
                            <div className="min-w-0 flex-1">
                              <span className="font-mono text-[9.5px] font-bold text-amber-600 dark:text-amber-400 mr-1.5">
                                [{item.code}]
                              </span>
                              <span className="font-bold text-slate-800 dark:text-slate-200 text-xs">{item.name}</span>
                            </div>
                            <div className="text-right shrink-0 font-mono">
                              <div className="font-bold text-slate-900 dark:text-slate-100 text-xs">
                                {item.currentStock} {item.unit}
                              </div>
                              <div className="text-[10px] text-amber-600 dark:text-amber-300 font-bold">
                                {formatINR(item.salePrice)}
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
                  DESKTOP 4-PANEL GRID (>= lg) WITH SEARCH & SORTABLE HEADERS
              ========================================================= */}
              <div className="hidden lg:flex flex-col flex-1 min-h-0 gap-2 overflow-hidden">
                {/* TOP HALF: PRODUCTION RECEIPTS (LEFT) VS SALES INVOICES OUTFLOW (RIGHT) */}
                <div className="flex-1 min-h-0 grid grid-cols-2 gap-2">
                  {/* PANEL 1: PRODUCTION RECEIPTS & INFLOW */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden flex flex-col min-h-0 border-t-2 border-t-blue-500">
                    <div className="bg-gradient-to-r from-slate-50 via-blue-50/50 to-slate-50 dark:from-slate-900 dark:via-blue-950/30 dark:to-slate-900 px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 shrink-0 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Factory className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                        <span className="font-black text-[11px] text-slate-900 dark:text-white uppercase tracking-wider whitespace-nowrap">
                          Production Receipts & Inflow
                        </span>
                        <span className="px-1.5 py-0.2 rounded-full text-[9.5px] font-mono font-bold bg-blue-100 dark:bg-blue-950/70 text-blue-800 dark:text-blue-300 border border-blue-200 dark:border-blue-800 whitespace-nowrap">
                          {filteredProduction.length}
                          {productionSearch ? `/${batches.length}` : ''}
                        </span>
                        {lastProduction && (
                          <span
                            className="hidden xl:inline-flex items-center gap-1 text-[9.5px] text-slate-500 dark:text-slate-400 truncate max-w-[155px]"
                            title={`Last: ${lastProduction.referenceNo || lastProduction.batchNo} • ${lastProduction.actualOutput} ${lastProduction.unit} (${lastProduction.status})`}
                          >
                            <span>Last:</span>
                            <strong className="font-mono text-slate-700 dark:text-slate-200 truncate">
                              {lastProduction.rawReferenceNo || lastProduction.referenceNo}
                            </strong>
                          </span>
                        )}
                      </div>
                      <PanelSearchInput
                        value={productionSearch}
                        onChange={setProductionSearch}
                        placeholder="Search prod no, status..."
                        accentClass="focus-within:border-blue-400"
                      />
                    </div>

                    <div className="flex-1 min-h-0 overflow-auto">
                      <table className="w-full text-[11px] border-collapse">
                        <thead className="bg-slate-50 dark:bg-slate-950/90 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] font-bold uppercase sticky top-0 z-10 backdrop-blur-xs">
                          <tr>
                            <SortableTh
                              label="Production No"
                              sortKey="prodNo"
                              sortState={productionSort}
                              onSort={(k, d) => setProductionSort((prev) => nextSortState(prev, k, d))}
                              defaultDir="desc"
                            />
                            <SortableTh
                              label="Actual Yield"
                              sortKey="actualOutput"
                              sortState={productionSort}
                              onSort={(k, d) => setProductionSort((prev) => nextSortState(prev, k, d))}
                              defaultDir="desc"
                              align="right"
                            />
                            <SortableTh
                              label="Cost/Unit"
                              sortKey="unitCost"
                              sortState={productionSort}
                              onSort={(k, d) => setProductionSort((prev) => nextSortState(prev, k, d))}
                              defaultDir="desc"
                              align="right"
                            />
                            <SortableTh
                              label="Grand Total"
                              sortKey="grandTotal"
                              sortState={productionSort}
                              onSort={(k, d) => setProductionSort((prev) => nextSortState(prev, k, d))}
                              defaultDir="desc"
                              align="right"
                            />
                            <SortableTh
                              label="Status"
                              sortKey="status"
                              sortState={productionSort}
                              onSort={(k, d) => setProductionSort((prev) => nextSortState(prev, k, d))}
                              defaultDir="asc"
                              align="center"
                            />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-sans">
                          {filteredProduction.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="py-8 text-center text-slate-400 italic text-[11px]">
                                {productionSearch
                                  ? 'No production runs match filter'
                                  : 'No manufacturing runs or production receipts recorded'}
                              </td>
                            </tr>
                          ) : (
                            filteredProduction.map((b, idx) => (
                              <tr
                                key={b.dayOutputId || b.id || idx}
                                className="hover:bg-blue-50/50 dark:hover:bg-blue-950/30 transition-colors"
                              >
                                <td className="py-1.5 px-2.5 whitespace-nowrap">
                                  {renderProductionNoLink(b)}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-black text-emerald-600 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                                  <div>
                                    {b.actualOutput} {b.unit}
                                  </div>
                                  <span className="text-[9px] text-emerald-600/80 dark:text-emerald-400/80 font-normal">
                                    {b.yieldPercent}% Yield
                                  </span>
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap font-bold tabular-nums">
                                  {formatINR(b.unitCost || costPrice)}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-900 dark:text-white font-extrabold whitespace-nowrap tabular-nums">
                                  {formatINR(
                                    b.grandTotal ||
                                      b.totalCost ||
                                      Number(b.actualOutput || 0) * Number(b.unitCost || costPrice)
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-center whitespace-nowrap">
                                  <span
                                    className={`px-2 py-0.5 rounded text-[9px] font-bold uppercase border ${getStatusBadgeClasses(
                                      b.status
                                    )}`}
                                  >
                                    {b.status}
                                  </span>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 px-2.5 py-1 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-[10px] font-mono shrink-0">
                      <span className="text-slate-500 dark:text-slate-400 font-bold uppercase">Total Inflow:</span>
                      <div className="flex items-center gap-2.5">
                        <span className="font-bold text-blue-700 dark:text-blue-300">
                          {filteredInflowQty} {baseUom}
                        </span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {formatINR(filteredInflowAmt)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* PANEL 2: SALES INVOICES OUTFLOW */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden flex flex-col min-h-0 border-t-2 border-t-rose-500">
                    <div className="bg-gradient-to-r from-slate-50 via-rose-50/40 to-slate-50 dark:from-slate-900 dark:via-rose-950/25 dark:to-slate-900 px-2.5 py-1.5 border-b border-slate-200 dark:border-slate-800 shrink-0 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <ShoppingCart className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0" />
                        <span className="font-black text-[11px] text-slate-900 dark:text-white uppercase tracking-wider whitespace-nowrap">
                          Sales Invoices Outflow
                        </span>
                        <span className="px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-emerald-100 dark:bg-emerald-950/70 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 whitespace-nowrap">
                          Invoices Only ({filteredOrders.length}
                          {salesSearch ? `/${orders.length}` : ''})
                        </span>
                        {waitingOrders.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setBottomTab('waiting')}
                            className="hidden xl:inline-flex px-1.5 py-0.2 rounded-full text-[9px] font-bold bg-yellow-100 dark:bg-yellow-950/70 text-yellow-900 dark:text-yellow-200 border border-yellow-400 hover:bg-yellow-200 cursor-pointer transition-colors whitespace-nowrap"
                            title="Open Waiting List QT/SO tab"
                          >
                            🟡 {totalWaitingQty} {baseUom} ({waitingOrders.length})
                          </button>
                        )}
                        {lastSale && waitingOrders.length === 0 && (
                          <span
                            className="hidden xl:inline-flex items-center gap-1 text-[9.5px] text-slate-500 dark:text-slate-400 truncate max-w-[140px]"
                            title={`Last: ${formatDate(lastSale.orderDate)} • ${lastSale.customerName}`}
                          >
                            <span>Last:</span>
                            <strong className="font-mono text-slate-700 dark:text-slate-200">
                              {formatDate(lastSale.orderDate)}
                            </strong>
                          </span>
                        )}
                      </div>
                      <PanelSearchInput
                        value={salesSearch}
                        onChange={setSalesSearch}
                        placeholder="Search invoice, party..."
                        accentClass="focus-within:border-rose-400"
                      />
                    </div>

                    <div className="flex-1 min-h-0 overflow-auto">
                      <table className="w-full text-[11px] border-collapse">
                        <thead className="bg-slate-50 dark:bg-slate-950/90 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] font-bold uppercase sticky top-0 z-10 backdrop-blur-xs">
                          <tr>
                            <SortableTh
                              label="Date"
                              sortKey="date"
                              sortState={salesSort}
                              onSort={(k, d) => setSalesSort((prev) => nextSortState(prev, k, d))}
                              defaultDir="desc"
                            />
                            <SortableTh
                              label="Party / Invoice Ref"
                              sortKey="party"
                              sortState={salesSort}
                              onSort={(k, d) => setSalesSort((prev) => nextSortState(prev, k, d))}
                              defaultDir="asc"
                            />
                            <SortableTh
                              label="Quantity"
                              sortKey="qty"
                              sortState={salesSort}
                              onSort={(k, d) => setSalesSort((prev) => nextSortState(prev, k, d))}
                              defaultDir="desc"
                              align="right"
                            />
                            <SortableTh
                              label="Rate & Tax"
                              sortKey="rate"
                              sortState={salesSort}
                              onSort={(k, d) => setSalesSort((prev) => nextSortState(prev, k, d))}
                              defaultDir="desc"
                              align="right"
                            />
                            <SortableTh
                              label="Type & Source"
                              sortKey="type"
                              sortState={salesSort}
                              onSort={(k, d) => setSalesSort((prev) => nextSortState(prev, k, d))}
                              defaultDir="asc"
                              align="center"
                            />
                            <SortableTh
                              label="Amount"
                              sortKey="amount"
                              sortState={salesSort}
                              onSort={(k, d) => setSalesSort((prev) => nextSortState(prev, k, d))}
                              defaultDir="desc"
                              align="right"
                            />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-sans">
                          {filteredOrders.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-slate-400 italic text-[11px]">
                                {salesSearch
                                  ? 'No converted invoice sales match filter'
                                  : `No converted sales invoices recorded yet${
                                      waitingOrders.length > 0
                                        ? ` (${waitingOrders.length} pending QT/SO in Yellow Waiting List)`
                                        : ''
                                    }`}
                              </td>
                            </tr>
                          ) : (
                            filteredOrders.map((o, idx) => (
                              <tr
                                key={o.id || idx}
                                className="hover:bg-rose-50/40 dark:hover:bg-rose-950/25 transition-colors"
                              >
                                <td className="py-1.5 px-2 font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                  {formatDate(o.orderDate)}
                                </td>
                                <td className="py-1.5 px-2 max-w-[190px]">
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span
                                      onMouseEnter={(e) => showHoverTooltip(o.customerName, e)}
                                      onMouseLeave={() => setHoverTooltip(null)}
                                      title={o.customerName}
                                      className="font-semibold text-slate-800 dark:text-slate-200 cursor-help border-b border-dotted border-slate-300 dark:border-slate-700 whitespace-nowrap"
                                    >
                                      {formatShortName(o.customerName, 12)}
                                    </span>
                                    <a
                                      href={getSalesOrderUrl(o)}
                                      onClick={(e) => handleOrderLinkClick(e, o)}
                                      title={`Open Invoice ${o.docNo || o.referenceNo} (${o.customerName})`}
                                      className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-rose-50 dark:bg-rose-950/70 border border-rose-200/80 dark:border-rose-800 text-[9.5px] font-mono font-bold text-rose-700 dark:text-rose-300 hover:underline whitespace-nowrap shrink-0"
                                    >
                                      <span>{o.docNo || o.referenceNo}</span>
                                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                    </a>
                                  </div>
                                  <div className="text-[9px] text-slate-400 font-mono">
                                    HSN: {o.hsnCode || '21050000'}
                                  </div>
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-black text-rose-600 dark:text-rose-400 whitespace-nowrap tabular-nums">
                                  {o.orderedQty} {o.unit}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                                  <div className="font-bold">{formatINR(o.unitPrice)}</div>
                                  <span className="text-[9px] text-slate-400 font-sans">
                                    GST {o.gstRate || 5}% • {o.discountPercent || 0}% Disc
                                  </span>
                                </td>
                                <td className="py-1.5 px-2 text-center whitespace-nowrap">
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 uppercase">
                                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                                    <span>{o.stageLabel || o.orderType || 'Tax Invoice'}</span>
                                  </span>
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-black text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                                  {formatINR(o.subtotal)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 px-2.5 py-1 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-[10px] font-mono shrink-0 flex-wrap gap-2">
                      <span className="text-slate-500 dark:text-slate-400 font-bold uppercase">
                        Total Invoice Outflow:
                      </span>
                      <div className="flex items-center gap-2.5">
                        {totalWaitingQty > 0 && (
                          <span className="text-yellow-800 dark:text-yellow-300 font-bold">
                            🟡 Wait: {totalWaitingQty} {baseUom} ({formatINR(totalWaitingAmt)})
                          </span>
                        )}
                        <span className="font-bold text-rose-600 dark:text-rose-400">
                          -{filteredOutflowQty} {baseUom} ({filteredOrders.length} Inv)
                        </span>
                        <span className="font-black text-slate-900 dark:text-white">
                          {formatINR(filteredOutflowAmt)}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>

                {/* BOTTOM HALF: TABBED PANEL (LEFT) VS SAME CATEGORY (RIGHT) */}
                <div className="flex-1 min-h-0 grid grid-cols-2 gap-2">
                  {/* PANEL 3: TABBED SUB-PANEL */}
                  <div className="bg-white dark:bg-slate-900 border border-slate-300/90 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden flex flex-col min-h-0 border-t-2 border-t-amber-500">
                    <div className="bg-gradient-to-r from-slate-50 via-amber-50/40 to-slate-50 dark:from-slate-900 dark:via-amber-950/20 dark:to-slate-900 px-2 py-1.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-1.5 shrink-0 flex-wrap">
                      <div className="flex items-center gap-1 flex-wrap">
                        <button
                          type="button"
                          onClick={() => setBottomTab('waiting')}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                            bottomTab === 'waiting'
                              ? 'bg-yellow-400 text-yellow-950 font-black shadow-xs'
                              : 'bg-yellow-50 dark:bg-yellow-950/40 text-yellow-800 dark:text-yellow-300 border border-yellow-300 dark:border-yellow-700 hover:bg-yellow-100'
                          }`}
                        >
                          🟡 QT/SO ({waitingOrders.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setBottomTab('bom')}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                            bottomTab === 'bom'
                              ? 'bg-amber-500 text-slate-950 font-black shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          ⚡ RM Used ({displayRMList.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setBottomTab('returns')}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                            bottomTab === 'returns'
                              ? 'bg-rose-500 text-white font-black shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          ↩ Returns ({returns.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setBottomTab('batches')}
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold transition-all cursor-pointer ${
                            bottomTab === 'batches'
                              ? 'bg-blue-600 text-white font-black shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                          }`}
                        >
                          📦 Batches & QC ({batches.length})
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {bottomTab === 'bom' && batchWiseRM.length > 0 && (
                          <div className="flex items-center gap-0.5 bg-slate-200 dark:bg-slate-800 p-0.5 rounded-md text-[9px] font-bold font-sans">
                            <button
                              type="button"
                              onClick={() => setBomViewMode('summary')}
                              className={`px-1.5 py-0.5 rounded cursor-pointer ${
                                bomViewMode === 'summary'
                                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                                  : 'text-slate-500 hover:text-slate-900'
                              }`}
                            >
                              Summary
                            </button>
                            <button
                              type="button"
                              onClick={() => setBomViewMode('batchwise')}
                              className={`px-1.5 py-0.5 rounded cursor-pointer ${
                                bomViewMode === 'batchwise'
                                  ? 'bg-white dark:bg-slate-900 text-amber-600 dark:text-amber-400 shadow-xs'
                                  : 'text-slate-500 hover:text-slate-900'
                              }`}
                            >
                              Batch-Wise ({batchWiseRM.length})
                            </button>
                          </div>
                        )}
                        <PanelSearchInput
                          value={bottomSearchMeta.value}
                          onChange={bottomSearchMeta.onChange}
                          placeholder={bottomSearchMeta.placeholder}
                          accentClass="focus-within:border-amber-400"
                          className="w-32 sm:w-40"
                        />
                      </div>
                    </div>

                    <div className="flex-1 min-h-0 overflow-auto">
                      {/* SUB-TAB 1: WAITING LIST QT/SO */}
                      {bottomTab === 'waiting' && (
                        <table className="w-full text-[11px] border-collapse">
                          <thead className="bg-yellow-50 dark:bg-yellow-950/60 text-yellow-900 dark:text-yellow-200 border-b border-yellow-200 dark:border-yellow-800 text-[9.5px] font-bold uppercase sticky top-0 z-10 backdrop-blur-xs">
                            <tr>
                              <SortableTh
                                label="Doc Ref"
                                sortKey="docRef"
                                sortState={waitingSort}
                                onSort={(k, d) => setWaitingSort((prev) => nextSortState(prev, k, d))}
                              />
                              <SortableTh
                                label="Stage"
                                sortKey="stage"
                                sortState={waitingSort}
                                onSort={(k, d) => setWaitingSort((prev) => nextSortState(prev, k, d))}
                              />
                              <SortableTh
                                label="Customer"
                                sortKey="customer"
                                sortState={waitingSort}
                                onSort={(k, d) => setWaitingSort((prev) => nextSortState(prev, k, d))}
                              />
                              <SortableTh
                                label="Waiting Qty"
                                sortKey="qty"
                                sortState={waitingSort}
                                onSort={(k, d) => setWaitingSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                              <SortableTh
                                label="Amount"
                                sortKey="amount"
                                sortState={waitingSort}
                                onSort={(k, d) => setWaitingSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                              <SortableTh
                                label="Delivery & Status"
                                sortKey="delivery"
                                sortState={waitingSort}
                                onSort={(k, d) => setWaitingSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="center"
                              />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-yellow-100 dark:divide-yellow-900/40 font-mono">
                            {filteredWaitingOrders.length === 0 ? (
                              <tr>
                                <td colSpan={6} className="py-6 text-center text-slate-400 italic text-[11px] font-sans">
                                  {waitingSearch
                                    ? 'No waiting orders match filter'
                                    : 'No pending Quotations or un-invoiced Sales Orders'}
                                </td>
                              </tr>
                            ) : (
                              filteredWaitingOrders.map((w, idx) => (
                                <tr
                                  key={w.id || idx}
                                  className="bg-yellow-50/40 dark:bg-yellow-950/20 hover:bg-yellow-100/70 dark:hover:bg-yellow-950/40 transition-colors"
                                >
                                  <td className="py-1.5 px-2 whitespace-nowrap">
                                    <a
                                      href={getSalesOrderUrl(w)}
                                      onClick={(e) => handleOrderLinkClick(e, w)}
                                      className="inline-flex items-center gap-1 font-bold text-indigo-700 dark:text-indigo-300 hover:underline"
                                      title={`Open ${w.orderType} in Sales List`}
                                    >
                                      <span>{w.docNo || w.referenceNo}</span>
                                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                    </a>
                                  </td>
                                  <td className="py-1.5 px-2 whitespace-nowrap font-sans">
                                    <span className="px-1.5 py-0.5 rounded bg-yellow-200 dark:bg-yellow-800/80 text-yellow-950 dark:text-yellow-100 text-[9px] font-bold border border-yellow-400">
                                      🟡 {w.orderType}
                                    </span>
                                  </td>
                                  <td
                                    className="py-1.5 px-2 text-slate-900 dark:text-white font-sans font-semibold truncate max-w-[140px]"
                                    onMouseEnter={(e) => showHoverTooltip(w.customerName, e)}
                                    onMouseLeave={() => setHoverTooltip(null)}
                                  >
                                    {w.customerName}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-black text-yellow-900 dark:text-yellow-200 whitespace-nowrap tabular-nums">
                                    {w.orderedQty} {w.unit}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-bold text-slate-800 dark:text-slate-200 whitespace-nowrap tabular-nums">
                                    {formatINR(w.subtotal)}
                                  </td>
                                  <td className="py-1.5 px-2 text-center font-sans text-[9.5px] whitespace-nowrap">
                                    <span className="text-slate-500 mr-1">{formatDate(w.deliveryDate)}</span>
                                    <span className="px-1.5 py-0.2 rounded bg-yellow-100 dark:bg-yellow-900/60 text-yellow-900 dark:text-yellow-200 font-bold">
                                      {w.status}
                                    </span>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      )}

                      {/* SUB-TAB 2a: RAW MATERIAL USED (SUMMARY) */}
                      {bottomTab === 'bom' && bomViewMode === 'summary' && (
                        <table className="w-full text-[11px] border-collapse">
                          <thead className="bg-slate-50 dark:bg-slate-950/90 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] font-bold uppercase sticky top-0 z-10 backdrop-blur-xs">
                            <tr>
                              <SortableTh
                                label="RM Code & Name"
                                sortKey="rm"
                                sortState={bomSort}
                                onSort={(k, d) => setBomSort((prev) => nextSortState(prev, k, d))}
                              />
                              <SortableTh
                                label="Consumption/Unit"
                                sortKey="consumption"
                                sortState={bomSort}
                                onSort={(k, d) => setBomSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                              <SortableTh
                                label="RM Price"
                                sortKey="price"
                                sortState={bomSort}
                                onSort={(k, d) => setBomSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                              <SortableTh
                                label="Total RM Cost"
                                sortKey="totalCost"
                                sortState={bomSort}
                                onSort={(k, d) => setBomSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                              <SortableTh
                                label="RM Stock Avail"
                                sortKey="stock"
                                sortState={bomSort}
                                onSort={(k, d) => setBomSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                            {filteredBomSummary.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="py-6 text-center text-slate-400 italic text-[11px] font-sans">
                                  {bomSearch
                                    ? 'No raw materials match filter'
                                    : 'No raw material BOM recipe or consumption recorded'}
                                </td>
                              </tr>
                            ) : (
                              filteredBomSummary.map((r, idx) => (
                                <tr
                                  key={r.id || idx}
                                  className="hover:bg-amber-50/40 dark:hover:bg-amber-950/20 transition-colors"
                                >
                                  <td className="py-1.5 px-2 max-w-[210px] truncate">
                                    <a
                                      href={`/rm/stock?rmId=${encodeURIComponent(r.rmId || r.id)}`}
                                      onClick={(e) => handleRawMaterialLinkClick(e, r.rmId || r.id)}
                                      onMouseEnter={(e) => showHoverTooltip(`[${r.rmCode}] ${r.rmName}`, e)}
                                      onMouseLeave={() => setHoverTooltip(null)}
                                      title="View Raw Material Stock"
                                      className="inline-flex items-center gap-1 hover:underline text-slate-900 dark:text-white"
                                    >
                                      <span className="font-bold text-amber-600 dark:text-amber-400">
                                        [{r.rmCode}]
                                      </span>
                                      <span className="font-sans font-semibold truncate">{r.rmName}</span>
                                      <ExternalLink className="w-2.5 h-2.5 text-indigo-500 shrink-0" />
                                    </a>
                                  </td>
                                  <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                                    {r.consumptionPerUnit} {r.rmUnit}
                                  </td>
                                  <td className="py-1.5 px-2 text-right text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                                    {formatINR(r.unitPrice)}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-black text-slate-900 dark:text-white whitespace-nowrap tabular-nums">
                                    {formatINR(r.totalCost)}
                                  </td>
                                  <td
                                    className={`py-1.5 px-2 text-right font-black whitespace-nowrap tabular-nums ${
                                      Number(r.currentStock || 0) <= 0
                                        ? 'text-rose-600 dark:text-rose-400'
                                        : 'text-emerald-600 dark:text-emerald-400'
                                    }`}
                                  >
                                    {r.currentStock} {r.rmUnit}
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      )}

                      {/* SUB-TAB 2b: RAW MATERIAL USED (BATCH-WISE) */}
                      {bottomTab === 'bom' && bomViewMode === 'batchwise' && (
                        <table className="w-full text-[11px] border-collapse">
                          <thead className="bg-slate-50 dark:bg-slate-950/90 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] font-bold uppercase sticky top-0 z-10 backdrop-blur-xs">
                            <tr>
                              <SortableTh
                                label="Production No"
                                sortKey="batchRef"
                                sortState={batchWiseRmSort}
                                onSort={(k, d) => setBatchWiseRmSort((prev) => nextSortState(prev, k, d))}
                              />
                              <SortableTh
                                label="Date & Shift"
                                sortKey="date"
                                sortState={batchWiseRmSort}
                                onSort={(k, d) => setBatchWiseRmSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                              />
                              <SortableTh
                                label="RM Ingredient"
                                sortKey="rm"
                                sortState={batchWiseRmSort}
                                onSort={(k, d) => setBatchWiseRmSort((prev) => nextSortState(prev, k, d))}
                              />
                              <SortableTh
                                label="Qty Consumed"
                                sortKey="qty"
                                sortState={batchWiseRmSort}
                                onSort={(k, d) => setBatchWiseRmSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                              <SortableTh
                                label="Unit Cost"
                                sortKey="unitCost"
                                sortState={batchWiseRmSort}
                                onSort={(k, d) => setBatchWiseRmSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                              <SortableTh
                                label="Batch Amount"
                                sortKey="amount"
                                sortState={batchWiseRmSort}
                                onSort={(k, d) => setBatchWiseRmSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                              <SortableTh
                                label="Status"
                                sortKey="status"
                                sortState={batchWiseRmSort}
                                onSort={(k, d) => setBatchWiseRmSort((prev) => nextSortState(prev, k, d))}
                                align="center"
                              />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                            {filteredBatchWiseRM.length === 0 ? (
                              <tr>
                                <td colSpan={7} className="py-6 text-center text-slate-400 italic text-[11px] font-sans">
                                  No batch-wise raw material usages matched filter
                                </td>
                              </tr>
                            ) : (
                              filteredBatchWiseRM.map((u, idx) => {
                                const batchObj = {
                                  id: u.batchId,
                                  referenceNo: u.dayNo ? `${u.referenceNo} • Day ${u.dayNo}` : u.referenceNo || u.batchNo,
                                  rawReferenceNo: u.referenceNo || u.batchNo,
                                  batchNo: u.batchNo,
                                  dayNo: u.dayNo,
                                  productionType: u.productionType,
                                  status: u.batchStatus,
                                };
                                return (
                                  <tr
                                    key={u.id || idx}
                                    className="hover:bg-amber-50/40 dark:hover:bg-amber-950/20 transition-colors"
                                  >
                                    <td className="py-1.5 px-2 whitespace-nowrap">
                                      {renderProductionNoLink(batchObj, { compact: true })}
                                    </td>
                                    <td className="py-1.5 px-2 text-slate-500 whitespace-nowrap">
                                      {formatDate(u.batchDate)} • {u.shift}
                                    </td>
                                    <td className="py-1.5 px-2 text-slate-900 dark:text-white max-w-[160px] truncate">
                                      <a
                                        href={`/rm/stock?rmId=${encodeURIComponent(u.rmId)}`}
                                        onClick={(e) => handleRawMaterialLinkClick(e, u.rmId)}
                                        className="hover:underline"
                                        title={`[${u.rmCode}] ${u.rmName}`}
                                      >
                                        <span className="font-bold text-amber-500 mr-1">[{u.rmCode}]</span>
                                        <span className="font-sans">{u.rmName}</span>
                                      </a>
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-bold text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                                      {u.consumedQty} {u.rmUnit}
                                    </td>
                                    <td className="py-1.5 px-2 text-right text-slate-500 whitespace-nowrap tabular-nums">
                                      {formatINR(u.unitPrice)}
                                    </td>
                                    <td className="py-1.5 px-2 text-right font-black text-emerald-600 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                                      {formatINR(u.totalCost)}
                                    </td>
                                    <td className="py-1.5 px-2 text-center whitespace-nowrap font-sans">
                                      <span
                                        className={`px-1.5 py-0.2 rounded text-[8.5px] font-bold uppercase border ${getStatusBadgeClasses(
                                          u.batchStatus
                                        )}`}
                                      >
                                        {u.batchStatus}
                                      </span>
                                    </td>
                                  </tr>
                                );
                              })
                            )}
                          </tbody>
                        </table>
                      )}

                      {/* SUB-TAB 3: SALES RETURNS */}
                      {bottomTab === 'returns' && (
                        <table className="w-full text-[11px] border-collapse">
                          <thead className="bg-slate-50 dark:bg-slate-950/90 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] font-bold uppercase sticky top-0 z-10 backdrop-blur-xs">
                            <tr>
                              <SortableTh
                                label="Date"
                                sortKey="date"
                                sortState={returnsSort}
                                onSort={(k, d) => setReturnsSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                              />
                              <SortableTh
                                label="Return No"
                                sortKey="returnNo"
                                sortState={returnsSort}
                                onSort={(k, d) => setReturnsSort((prev) => nextSortState(prev, k, d))}
                              />
                              <SortableTh
                                label="Customer"
                                sortKey="customer"
                                sortState={returnsSort}
                                onSort={(k, d) => setReturnsSort((prev) => nextSortState(prev, k, d))}
                              />
                              <SortableTh
                                label="Quantity"
                                sortKey="qty"
                                sortState={returnsSort}
                                onSort={(k, d) => setReturnsSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                              <SortableTh
                                label="Condition & Reason"
                                sortKey="reason"
                                sortState={returnsSort}
                                onSort={(k, d) => setReturnsSort((prev) => nextSortState(prev, k, d))}
                              />
                              <SortableTh
                                label="Status"
                                sortKey="status"
                                sortState={returnsSort}
                                onSort={(k, d) => setReturnsSort((prev) => nextSortState(prev, k, d))}
                                align="center"
                              />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                            {filteredReturns.length === 0 ? (
                              <tr>
                                <td colSpan={6} className="py-6 text-center text-slate-400 italic text-[11px] font-sans">
                                  {returnsSearch ? 'No sales returns match filter' : 'No customer sales returns logged'}
                                </td>
                              </tr>
                            ) : (
                              filteredReturns.map((r, idx) => (
                                <tr
                                  key={r.id || idx}
                                  className="hover:bg-rose-50/50 dark:hover:bg-rose-950/20 transition-colors"
                                >
                                  <td className="py-1.5 px-2 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                                    {formatDate(r.returnDate)}
                                  </td>
                                  <td className="py-1.5 px-2 whitespace-nowrap">
                                    <a
                                      href="/sales/returns"
                                      onClick={handleReturnLinkClick}
                                      className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-bold hover:underline"
                                      title="View Sales Returns"
                                    >
                                      <span>{r.referenceNo}</span>
                                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                    </a>
                                  </td>
                                  <td className="py-1.5 px-2 text-slate-900 dark:text-white font-sans truncate max-w-[120px]">
                                    {r.customerName}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-black text-rose-600 dark:text-rose-400 whitespace-nowrap tabular-nums">
                                    +{r.quantity} {r.unit}
                                  </td>
                                  <td className="py-1.5 px-2 text-slate-600 dark:text-slate-300 truncate max-w-[140px] font-sans">
                                    <span className="font-bold text-slate-700 dark:text-slate-200">
                                      {r.condition || 'Restocked'}
                                    </span>{' '}
                                    • {r.reason}
                                  </td>
                                  <td className="py-1.5 px-2 text-center whitespace-nowrap">
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-teal-50 dark:bg-teal-950 text-teal-700 dark:text-teal-300 border border-teal-200 dark:border-teal-800 uppercase font-sans">
                                      {r.status}
                                    </span>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      )}

                      {/* SUB-TAB 4: BATCHES & QC */}
                      {bottomTab === 'batches' && (
                        <table className="w-full text-[11px] border-collapse">
                          <thead className="bg-slate-50 dark:bg-slate-950/90 text-slate-600 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] font-bold uppercase sticky top-0 z-10 backdrop-blur-xs">
                            <tr>
                              <SortableTh
                                label="Production No"
                                sortKey="prodNo"
                                sortState={batchesQcSort}
                                onSort={(k, d) => setBatchesQcSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                              />
                              <SortableTh
                                label="Actual Yield"
                                sortKey="actualOutput"
                                sortState={batchesQcSort}
                                onSort={(k, d) => setBatchesQcSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                              <SortableTh
                                label="QC Status"
                                sortKey="qcStatus"
                                sortState={batchesQcSort}
                                onSort={(k, d) => setBatchesQcSort((prev) => nextSortState(prev, k, d))}
                                align="center"
                              />
                              <SortableTh
                                label="Unit Cost"
                                sortKey="unitCost"
                                sortState={batchesQcSort}
                                onSort={(k, d) => setBatchesQcSort((prev) => nextSortState(prev, k, d))}
                                defaultDir="desc"
                                align="right"
                              />
                              <SortableTh
                                label="Batch Status"
                                sortKey="status"
                                sortState={batchesQcSort}
                                onSort={(k, d) => setBatchesQcSort((prev) => nextSortState(prev, k, d))}
                                align="center"
                              />
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                            {filteredBatchesQc.length === 0 ? (
                              <tr>
                                <td colSpan={5} className="py-6 text-center text-slate-400 italic text-[11px] font-sans">
                                  {batchesQcSearch ? 'No batches match filter' : 'No batches found'}
                                </td>
                              </tr>
                            ) : (
                              filteredBatchesQc.map((b, idx) => (
                                <tr
                                  key={b.dayOutputId || b.id || idx}
                                  className="hover:bg-blue-50/40 dark:hover:bg-blue-950/20 transition-colors"
                                >
                                  <td className="py-1.5 px-2 whitespace-nowrap">
                                    {renderProductionNoLink(b, { compact: true })}
                                  </td>
                                  <td className="py-1.5 px-2 text-right font-black text-emerald-600 dark:text-emerald-400 whitespace-nowrap tabular-nums">
                                    {b.actualOutput} {b.unit}
                                  </td>
                                  <td className="py-1.5 px-2 text-center whitespace-nowrap">
                                    <span
                                      className={`px-1.5 py-0.2 rounded text-[9px] font-bold font-sans border ${
                                        b.qcStatus === 'APPROVED'
                                          ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800'
                                          : 'bg-amber-50 dark:bg-amber-950 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-800'
                                      }`}
                                    >
                                      {b.qcStatus}
                                    </span>
                                  </td>
                                  <td className="py-1.5 px-2 text-right text-slate-700 dark:text-slate-300 whitespace-nowrap tabular-nums">
                                    {formatINR(b.unitCost)}
                                  </td>
                                  <td className="py-1.5 px-2 text-center whitespace-nowrap font-sans">
                                    <span
                                      className={`px-1.5 py-0.2 rounded text-[9px] font-bold uppercase border ${getStatusBadgeClasses(
                                        b.status
                                      )}`}
                                    >
                                      {b.status}
                                    </span>
                                  </td>
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      )}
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
                          {filteredCategoryProducts.length}
                          {categorySearch ? `/${categoryProducts.length}` : ''} items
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
                            <SortableTh
                              label="Item Name"
                              sortKey="name"
                              sortState={categorySort}
                              onSort={(k, d) => setCategorySort((prev) => nextSortState(prev, k, d))}
                              defaultDir="asc"
                            />
                            <SortableTh
                              label="In Stock"
                              sortKey="stock"
                              sortState={categorySort}
                              onSort={(k, d) => setCategorySort((prev) => nextSortState(prev, k, d))}
                              defaultDir="desc"
                              align="right"
                            />
                            <SortableTh
                              label="Sale Price"
                              sortKey="price"
                              sortState={categorySort}
                              onSort={(k, d) => setCategorySort((prev) => nextSortState(prev, k, d))}
                              defaultDir="desc"
                              align="right"
                            />
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-sans">
                          {filteredCategoryProducts.length === 0 ? (
                            <tr>
                              <td colSpan={3} className="py-6 text-center text-slate-400 italic text-[11px]">
                                {categorySearch ? 'No category items match filter' : 'No other items in this category'}
                              </td>
                            </tr>
                          ) : (
                            filteredCategoryProducts.map((item) => (
                              <tr
                                key={item.id}
                                onClick={() => handleSwitchProduct(item.id)}
                                className="hover:bg-indigo-50/70 dark:hover:bg-indigo-950/50 transition-colors cursor-pointer group"
                                title={`Click to switch Stock Query to ${item.name}`}
                              >
                                <td className="py-1.5 px-2 max-w-[240px] truncate">
                                  <span className="font-mono text-[9.5px] font-bold text-amber-600 dark:text-amber-400 mr-1.5">
                                    [{item.code}]
                                  </span>
                                  <span
                                    className="font-semibold text-slate-800 dark:text-slate-200 group-hover:text-indigo-600 dark:group-hover:text-indigo-400"
                                    onMouseEnter={(e) => showHoverTooltip(`[${item.code}] ${item.name}`, e)}
                                    onMouseLeave={() => setHoverTooltip(null)}
                                  >
                                    {item.name}
                                  </span>
                                  {item.subcategory && item.subcategory !== '-' && (
                                    <span className="text-[9px] text-slate-400 ml-1">({item.subcategory})</span>
                                  )}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap tabular-nums">
                                  {item.currentStock} {item.unit}
                                </td>
                                <td className="py-1.5 px-2 text-right font-mono font-black text-amber-600 dark:text-amber-300 whitespace-nowrap tabular-nums">
                                  {formatINR(item.salePrice)}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>

                    <div className="bg-slate-50 dark:bg-slate-950 px-2.5 py-1 border-t border-slate-200 dark:border-slate-800 flex justify-between items-center text-[10px] font-mono shrink-0 text-slate-500 dark:text-slate-400">
                      <span className="flex items-center gap-1 text-indigo-600 dark:text-indigo-400 font-sans font-medium">
                        <Sparkles className="w-2.5 h-2.5" /> Click any item to switch view
                      </span>
                      <span className="font-bold text-amber-500">F4 Switch</span>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
