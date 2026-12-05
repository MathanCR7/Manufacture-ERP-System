import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate, useParams, useSearchParams, useLocation } from 'react-router-dom';
import { api } from '@/lib/axios';
import { 
  Factory, ArrowLeft, Save, Play, CheckCircle2, RefreshCw, Calendar, 
  Layers, Clock, AlertCircle, Sparkles, Database, Check, Package,
  Sliders, ChevronRight, Boxes, RotateCcw, Plus, ShoppingCart, User,
  ExternalLink, ChevronDown, ChevronUp, ArrowRight, X, Search, Phone
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import ProductionBasePicker from '../components/ProductionBasePicker';
import ProductionTemplatePicker from '../components/ProductionTemplatePicker';
import BatchAllocationGrid from '../components/BatchAllocationGrid';
import CostingSummaryFooter from '../components/CostingSummaryFooter';
import StandardFactoryStagesPalette from '../components/StandardFactoryStagesPalette';
import ProductionLabourPicker from '../components/ProductionLabourPicker';
import ProductionItemSearchModal from '../components/ProductionItemSearchModal';
import { getProductionMasters, peekProductionMasters } from '../services/productionMasterCache';
import { getProductionDraft, saveProductionDraft, flushProductionDraft, clearProductionDraft } from '../services/productionDraftStore';
import { formatCleanUom, resolveCategoryName, resolveSubcategoryName } from '../utils/productionCalculation';
import { formatDateToDDMMYY } from '../utils/batchNumberUtil';
import Swal from 'sweetalert2';

const isUuid = (val) => typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);

export default function StandardProductionFormPage() {
  const navigate = useNavigate();
  const { id: paramId } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const salesOrderIdFromUrl = searchParams.get('salesOrderId') || searchParams.get('orderId');
  const editBatchId = paramId || searchParams.get('id') || searchParams.get('editId') || null;
  const isEditMode = Boolean(editBatchId);

  const [editingBatchNo, setEditingBatchNo] = useState('');
  const [editingBatchStatus, setEditingBatchStatus] = useState('');
  const [loadingBatch, setLoadingBatch] = useState(false);

  // ── Linked Sales Order Demand State ──
  const [linkedSalesOrder, setLinkedSalesOrder] = useState(() => location.state?.salesOrder || null);
  const [loadingSalesOrder, setLoadingSalesOrder] = useState(false);
  const [demandPanelOpen, setDemandPanelOpen] = useState(true);
  const [openSalesOrdersList, setOpenSalesOrdersList] = useState([]);

  // ── Searchable Sales Order Dropdown State ──
  const [soSearchQuery, setSoSearchQuery] = useState('');
  const [soDropdownOpen, setSoDropdownOpen] = useState(false);
  const soDropdownRef = useRef(null);

  // Close SO dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (soDropdownRef.current && !soDropdownRef.current.contains(e.target)) {
        setSoDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // ── Master Data from Live APIs ──
  const [bases, setBases] = useState([]);
  const [allTemplates, setAllTemplates] = useState([]);
  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [subcategories, setSubcategories] = useState([]);
  const [rawMaterialMasters, setRawMaterialMasters] = useState([]);
  const [uomMasters, setUomMasters] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshingPrices, setRefreshingPrices] = useState(false);

  // ── Workflow Selection State ──
  const [selectedBaseId, setSelectedBaseId] = useState('');
  const [selectedTemplate, setSelectedTemplate] = useState(null);

  // ── Product Selection (Step 3) ──
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [selectedSubcategoryId, setSelectedSubcategoryId] = useState('');
  const [selectedProducts, setSelectedProducts] = useState([]);

  // ── Production Parameters (Card 1: Shift & Date Parameters) ──
  const [productionDate, setProductionDate] = useState(new Date().toISOString().split('T')[0]);
  const [shortBatchCode, setShortBatchCode] = useState(() => formatDateToDDMMYY(new Date()));
  const [shortBatchCodeCustomized, setShortBatchCodeCustomized] = useState(false);
  const [shift, setShift] = useState('Morning');
  const [machineLine, setMachineLine] = useState('Main Processing Line');
  const [expiryDays, setExpiryDays] = useState(365);
  const [note, setNote] = useState('');

  // ── Labour Allocation ──
  const [labourCount, setLabourCount] = useState(1);
  const [assignedStaffIds, setAssignedStaffIds] = useState([]);
  const [labourStaffDetails, setLabourStaffDetails] = useState([]);

  // ── Wastage & Overhead ──
  const [wastagePct, setWastagePct] = useState(0);
  const [overheadPct, setOverheadPct] = useState(0);

  // ── Raw Materials & Lot Tracking (Section 4) ──
  const [rawMaterials, setRawMaterials] = useState([]);

  // ── Universal Item Search Modal State (Sales / SAP Order Style) ──
  const [searchModalOpen, setSearchModalOpen] = useState(false);
  const [searchModalMode, setSearchModalMode] = useState('RM_MULTI');

  const handleAddSelectedRMs = (materials) => {
    const newLines = materials.map(rm => ({
      rmId: rm.id,
      rmCode: rm.code,
      rmName: rm.printName || rm.name,
      category: rm.category || 'Raw Material',
      description: '',
      baseTemplateQty: 10,
      baseRequiredQty: 10,
      altRequiredQty: 10,
      requiredQty: 10,
      baseUom: rm.consumptionUnit || rm.unitId || 'kg',
      selectedUom: rm.consumptionUnit || rm.unitId || 'kg',
      activeEntryMode: 'BASE',
      unitRate: Number(rm.ratePerUnit || 0),
      baseRate: Number(rm.ratePerUnit || 0),
      altRate: Number(rm.ratePerUnit || 0),
      rateSource: 'CATALOG',
      isOverhead: false,
      totalCost: Number(rm.ratePerUnit || 0) * 10,
      allocatedBatches: rm.availableBatches?.length > 0 ? [
        {
          batchId: rm.availableBatches[0].id,
          batchNo: rm.availableBatches[0].batchNo,
          allocatedQty: 10,
          remainingQty: rm.availableBatches[0].remainingQty,
          expiryDate: rm.availableBatches[0].expiryDate
        }
      ] : [],
      hasAlternateUom: Boolean(rm.hasAlternateUom),
      alternateUom: rm.alternateUom,
      baseUomQty: Number(rm.baseUomQty || 1),
      alternateUomQty: Number(rm.alternateUomQty || 1),
      conversionFactor: Number(rm.conversionFactor || 1)
    }));
    setRawMaterials(prev => [...prev, ...newLines]);
    Swal.fire({
      title: 'Raw Materials Added',
      text: `Added ${materials.length} raw material(s) with live DB UOMs and batches.`,
      icon: 'success',
      timer: 1500
    });
  };

  const handleSelectProductFromModal = (prod) => {
    if (selectedProducts.some(p => p.productId === prod.id)) {
      Swal.fire({ title: 'Already Added', text: 'This product is already selected in the batch.', icon: 'info' });
      return;
    }
    const newProd = {
      productId: prod.id,
      name: prod.name,
      code: prod.code,
      plannedQty: 2000,
      unit: formatCleanUom(prod.unit, 'pcs', prod)
    };
    setSelectedProducts(prev => [...prev, newProd]);
  };

  // ── Fetch linked Sales Order details if salesOrderId is in URL or state ──
  useEffect(() => {
    const targetSoId = salesOrderIdFromUrl || location.state?.salesOrderId;
    if (!targetSoId) {
      // Also fetch open sales orders list for optional side selection
      api.get('/orders')
        .then(res => {
          const list = Array.isArray(res.data) ? res.data : [];
          const openSOs = list.filter(o => 
            o.type === 'Sales Order' && 
            !o.deletedAt && 
            !o.isInvoicedOrder && 
            !(o.childOrders && o.childOrders.some(c => c.type === 'Invoice' || c.orderType === 'Invoice')) &&
            o.status !== 'Delivered'
          );
          setOpenSalesOrdersList(openSOs);
        })
        .catch(() => {});
      return;
    }

    if (linkedSalesOrder && linkedSalesOrder.id === targetSoId && linkedSalesOrder.items?.length > 0) return;

    let isSubscribed = true;
    setLoadingSalesOrder(true);
    api.get(`/orders/${targetSoId}`)
      .then(res => {
        if (!isSubscribed) return;
        const ord = res.data;
        if (ord) {
          setLinkedSalesOrder(ord);
          setNote(prev => prev ? prev : `Production for Sales Order #${ord.docNo || ord.referenceNo || ''} (${ord.customer?.name || ord.customerName || 'Customer'})`);
          
          // Auto-queue all items from the sales order into the batch if currently empty
          if (Array.isArray(ord.items) && ord.items.length > 0) {
            setSelectedProducts(prev => {
              if (prev && prev.length > 0) return prev;
              let firstBaseId = null;
              const queuedProds = ord.items.map(it => {
                const pId = it.productId || it.product?.id || it.id;
                const matchedMaster = products.find(p => p.id === pId) || it.product || {};
                const demandedQty = Number(it.shortfallQty > 0 ? it.shortfallQty : (it.quantity || 100));
                const prodName = matchedMaster.name || it.productName || it.name || 'End Product';
                const prodCode = matchedMaster.code || it.productCode || it.code || 'FG-ITEM';
                const prodUnit = formatCleanUom(matchedMaster.unit?.abbreviation || matchedMaster.unit?.name || it.uomName || matchedMaster.unit, 'pcs', matchedMaster);

                if (!firstBaseId && matchedMaster.baseId) {
                  firstBaseId = matchedMaster.baseId;
                }

                return {
                  productId: pId,
                  name: prodName,
                  code: prodCode,
                  series: matchedMaster.specifications?.series || matchedMaster.series || 'REGULAR',
                  group: matchedMaster.specifications?.group || matchedMaster.group || 'GENERAL',
                  factor: Number(matchedMaster.specifications?.factor || matchedMaster.factor || 1),
                  baseName: matchedMaster.specifications?.baseName || matchedMaster.baseName || selectedBaseName,
                  plannedQty: demandedQty,
                  unit: prodUnit
                };
              });

              if (firstBaseId && !selectedBaseId) {
                setSelectedBaseId(firstBaseId);
              }

              return queuedProds;
            });
          }
        }
      })
      .catch(err => {
        console.error('Failed to load linked sales order demand:', err);
      })
      .finally(() => {
        if (isSubscribed) setLoadingSalesOrder(false);
      });

    return () => { isSubscribed = false; };
  }, [salesOrderIdFromUrl, location.state]);

  // Handler to add a demanded product from the sales order to Step 3
  const handleAddProductFromSalesDemand = (item) => {
    const pId = item.productId || item.product?.id || item.id;
    if (selectedProducts.some(p => p.productId === pId)) {
      Swal.fire({ title: 'Already Added', text: 'This product is already selected in the batch queue.', icon: 'info' });
      return;
    }
    const matchedMaster = products.find(p => p.id === pId) || item.product || {};
    const demandedQty = Number(item.shortfallQty > 0 ? item.shortfallQty : (item.quantity || 100));
    const prodName = matchedMaster.name || item.productName || item.name || 'End Product';
    const prodCode = matchedMaster.code || item.productCode || item.code || 'FG-ITEM';
    const prodCat = resolveCategoryName(matchedMaster) || resolveCategoryName(item.product) || '';
    const prodSubCat = resolveSubcategoryName(matchedMaster) || resolveSubcategoryName(item.product) || '';
    const prodUnit = formatCleanUom(
      (typeof matchedMaster.unit === 'object' ? (matchedMaster.unit?.abbreviation || matchedMaster.unit?.name) : null) ||
      (typeof item.product?.unit === 'object' ? (item.product.unit?.abbreviation || item.product.unit?.name) : null) ||
      item.uomName ||
      item.unit ||
      item.product?.unitId ||
      matchedMaster.consumptionUnit ||
      matchedMaster.uom,
      'pcs',
      matchedMaster || item.product || item
    );

    const newProd = {
      productId: pId,
      name: prodName,
      code: prodCode,
      category: prodCat,
      subCategory: prodSubCat,
      series: matchedMaster.specifications?.series || matchedMaster.series || 'REGULAR',
      group: matchedMaster.specifications?.group || matchedMaster.group || 'GENERAL',
      factor: Number(matchedMaster.specifications?.factor || matchedMaster.factor || 1),
      baseName: matchedMaster.specifications?.baseName || matchedMaster.baseName || selectedBaseName,
      plannedQty: demandedQty,
      unit: prodUnit
    };

    setSelectedProducts(prev => [...prev, newProd]);

    if (!selectedBaseId && matchedMaster.baseId && bases.some(b => b.id === matchedMaster.baseId)) {
      setSelectedBaseId(matchedMaster.baseId);
    }
    if (!selectedTemplate && allTemplates.length > 0) {
      const matchTpl = allTemplates.find(t => (matchedMaster.baseId && t.baseId === matchedMaster.baseId) || t.baseId === selectedBaseId) || allTemplates[0];
      if (matchTpl) {
        handleSelectTemplate(matchTpl);
      }
    }
  };

  const handleRemoveProductFromSalesDemand = (itemOrId) => {
    const pId = typeof itemOrId === 'string' ? itemOrId : (itemOrId.productId || itemOrId.product?.id || itemOrId.id);
    setSelectedProducts(prev => prev.filter(p => p.productId !== pId));
  };

  // ── FILTER OPEN SALES ORDERS: ONLY ORDERS WITH SHORTFALL (NOT FULLY IN STOCK) ──
  // If every item in the sales order is already in stock and available (currentStock >= demandedQty), exclude it!
  const ordersNeedingProduction = useMemo(() => {
    return openSalesOrdersList.filter(so => {
      const items = Array.isArray(so.items) ? so.items : [];
      if (items.length === 0) return false;

      // An order needs production only if at least one item has a shortfall (demandedQty > currentStock)
      const hasShortfall = items.some(it => {
        const pId = it.productId || it.product?.id || it.id;
        const matchedMaster = products.find(p => p.id === pId) || it.product || {};
        const currentStock = Number(matchedMaster.currentStock ?? matchedMaster.stock ?? matchedMaster.availableStock ?? it.product?.currentStock ?? 0);
        const demandedQty = Number(it.shortfallQty > 0 ? it.shortfallQty : (it.quantity || 0));
        return demandedQty > currentStock;
      });

      return hasShortfall;
    });
  }, [openSalesOrdersList, products]);

  // Search filtered sales orders by SO# / DocNo, Customer Name, Phone #, or Total Quantity
  const filteredSalesOrders = useMemo(() => {
    if (!soSearchQuery.trim()) return ordersNeedingProduction;
    const q = soSearchQuery.toLowerCase().trim();
    return ordersNeedingProduction.filter(so => {
      const docNo = (so.docNo || so.referenceNo || '').toLowerCase();
      const custName = (so.customer?.name || so.customerName || '').toLowerCase();
      const phone = (so.customer?.phone || so.customer?.mobile || so.customerMobile || so.customerPhone || '').toLowerCase();
      const totalQty = String((so.items || []).reduce((sum, it) => sum + Number(it.quantity || 0), 0));
      return docNo.includes(q) || custName.includes(q) || phone.includes(q) || totalQty.includes(q);
    });
  }, [ordersNeedingProduction, soSearchQuery]);

  // Handle selecting a Sales Order from the searchable dropdown
  const handleSelectSalesOrderFromDropdown = (so) => {
    setLinkedSalesOrder(so);
    setNote(`Production for Sales Order #${so.docNo || so.referenceNo || ''} (${so.customer?.name || so.customerName || 'Customer'})`);
    setSoDropdownOpen(false);
    setSoSearchQuery('');

    // Automatically queue ALL items from the sales order into selectedProducts so none are skipped
    if (Array.isArray(so.items) && so.items.length > 0) {
      let firstBaseId = null;
      const queuedProds = so.items.map(it => {
        const pId = it.productId || it.product?.id || it.id;
        const matchedMaster = products.find(p => p.id === pId) || it.product || {};
        const demandedQty = Number(it.shortfallQty > 0 ? it.shortfallQty : (it.quantity || 100));
        const prodName = matchedMaster.name || it.productName || it.name || 'End Product';
        const prodCode = matchedMaster.code || it.productCode || it.code || 'FG-ITEM';
        const prodCat = resolveCategoryName(matchedMaster) || resolveCategoryName(it.product) || '';
        const prodSubCat = resolveSubcategoryName(matchedMaster) || resolveSubcategoryName(it.product) || '';
        const prodUnit = formatCleanUom(
          (typeof matchedMaster.unit === 'object' ? (matchedMaster.unit?.abbreviation || matchedMaster.unit?.name) : null) ||
          (typeof it.product?.unit === 'object' ? (it.product.unit?.abbreviation || it.product.unit?.name) : null) ||
          it.uomName ||
          it.unit ||
          it.product?.unitId ||
          matchedMaster.consumptionUnit ||
          matchedMaster.uom,
          'pcs',
          matchedMaster || it.product || it
        );

        if (!firstBaseId && matchedMaster.baseId) {
          firstBaseId = matchedMaster.baseId;
        }

        return {
          productId: pId,
          name: prodName,
          code: prodCode,
          category: prodCat,
          subCategory: prodSubCat,
          series: matchedMaster.specifications?.series || matchedMaster.series || 'REGULAR',
          group: matchedMaster.specifications?.group || matchedMaster.group || 'GENERAL',
          factor: Number(matchedMaster.specifications?.factor || matchedMaster.factor || 1),
          baseName: matchedMaster.specifications?.baseName || matchedMaster.baseName || selectedBaseName,
          plannedQty: demandedQty,
          unit: prodUnit
        };
      });

      setSelectedProducts(queuedProds);

      if (firstBaseId && bases.some(b => b.id === firstBaseId)) {
        setSelectedBaseId(firstBaseId);
      }
      if (allTemplates.length > 0) {
        const matchTpl = allTemplates.find(t => (firstBaseId && t.baseId === firstBaseId) || t.baseId === selectedBaseId) || allTemplates[0];
        if (matchTpl) {
          handleSelectTemplate(matchTpl);
        }
      }

      Swal.fire({
        title: 'Sales Order Demand Loaded',
        text: `Loaded SO #${so.docNo || so.referenceNo} with all ${queuedProds.length} item(s) (${queuedProds.reduce((s, p) => s + p.plannedQty, 0)} pcs).`,
        icon: 'success',
        timer: 1800,
        showConfirmButton: false
      });
    }
  };

  const handleAddAllSalesDemandProducts = () => {
    if (!linkedSalesOrder?.items || linkedSalesOrder.items.length === 0) return;
    let count = 0;
    linkedSalesOrder.items.forEach(it => {
      const pId = it.productId || it.product?.id || it.id;
      if (!selectedProducts.some(p => p.productId === pId)) {
        handleAddProductFromSalesDemand(it);
        count++;
      }
    });

    if (count > 0) {
      Swal.fire({
        title: 'Products Added to Batch Queue',
        text: `Successfully queued all ${count} sales order product(s) for standard production.`,
        icon: 'success',
        timer: 1800,
        showConfirmButton: false
      });
    } else {
      Swal.fire({
        title: 'All Products Already Queued',
        text: 'All items from this sales order are already in the batch queue.',
        icon: 'info',
        timer: 1500
      });
    }
  };

  // ── 14 Standard Factory Stages Palette (Section 5 & 6) ──
  const [timelineStages, setTimelineStages] = useState([
    { id: 'ageing', name: 'Ageing', category: 'Thermal & Mixing', durationMonths: 0, durationDays: 0, durationHours: 0, durationMinutes: 30, desc: 'Mix aging in refrigerated vats at 4°C' },
    { id: 'vat', name: 'VAT', category: 'Thermal & Mixing', durationMonths: 0, durationDays: 0, durationHours: 0, durationMinutes: 45, desc: 'Holding and agitation in process tanks' },
    { id: 'cf', name: 'CF – Cont. Freezer', category: 'Freezing & Molding', durationMonths: 0, durationDays: 0, durationHours: 0, durationMinutes: 60, desc: 'Continuous scraped surface freezing' },
    { id: 'bf', name: 'BF – Bath Freezer', category: 'Freezing & Molding', durationMonths: 0, durationDays: 0, durationHours: 0, durationMinutes: 45, desc: 'Brine tank sub-zero mold immersion' }
  ]);
  const [learnedFormulationNotice, setLearnedFormulationNotice] = useState(null);

  // Total Planned Production Quantity across products
  const totalPlannedQty = useMemo(() => {
    if (selectedProducts.length === 0) return 2000;
    return selectedProducts.reduce((sum, p) => sum + Number(p.plannedQty || 0), 0);
  }, [selectedProducts]);

  // UOM Lookup Map
  const uomLookup = useMemo(() => {
    const map = new Map();
    uomMasters.forEach(u => {
      if (u.id) map.set(u.id, u.abbreviation || u.name);
    });
    return map;
  }, [uomMasters]);

  const resolveUomString = useCallback((val, fallback = 'Kg') => {
    if (!val) return fallback;
    if (uomLookup.has(val)) return uomLookup.get(val);
    if (isUuid(val)) return fallback;
    return val;
  }, [uomLookup]);

  // Helper to construct scaled formulation lines from template
  const buildLinesFromTemplate = useCallback((tpl, plannedQty, rmMasters = rawMaterialMasters, uoms = uomMasters) => {
    if (!tpl || !Array.isArray(tpl.lines)) return [];
    const templateOutput = Number(tpl.outputQty || 2000);
    const scalingFactor = (plannedQty || 2000) / (templateOutput || 2000);

    const uMap = new Map();
    (uoms || []).forEach(u => {
      if (u.id) uMap.set(u.id, u.abbreviation || u.name);
    });
    const resolveUom = (val, fb = 'Kg') => {
      if (!val) return fb;
      if (uMap.has(val)) return uMap.get(val);
      if (isUuid(val)) return fb;
      return val;
    };

    return (tpl.lines || []).map(l => {
      const scaledQty = Number((Number(l.quantity) * scalingFactor).toFixed(4));
      const rate = Number(l.rate || 0);

      const rm = (rmMasters || []).find(r =>
        r.id === l.rawMaterialId ||
        (r.code && r.code.toUpperCase() === (l.rawMaterialId || '').toUpperCase()) ||
        (r.name && r.name.trim().toLowerCase() === (l.rawMaterialName || '').trim().toLowerCase())
      ) || {};

      const hasAlt = Boolean(rm?.id ? (rm.hasAlternateUom && rm.alternateUom) : (l.hasAlternateUom && l.alternateUom));
      const rawBase = (rm?.id ? (rm.unitId || rm.consumptionUnit) : (l.baseUom || l.uom)) || 'liter';
      const baseUom = resolveUom(rawBase, l.uom || 'liter');
      const altUom = hasAlt ? resolveUom(rm?.alternateUom || l.alternateUom, null) : null;
      const bQty = Number(rm?.baseUomQty || l.baseUomQty || 1);
      const aQty = Number(rm?.alternateUomQty || l.alternateUomQty || 1);
      const factor = hasAlt ? Number(rm?.conversionFactor || (aQty / (bQty || 1)) || 1) : 1;
      const altRate = (hasAlt && factor > 0) ? Number((rate / factor).toFixed(4)) : rate;
      const altQty = hasAlt ? Number((scaledQty * factor).toFixed(3)) : scaledQty;
      const isAlt = false;

      return {
        rmId: rm.id || l.rawMaterialId,
        rmCode: rm.code || l.rawMaterialCode || 'RM',
        rmName: l.rawMaterialName || rm.name,
        category: (rm.category && typeof rm.category === 'object') ? (rm.category.name || '') : (rm.category || l.category || ''),
        description: rm.description || l.description || '',
        baseTemplateQty: Number(l.quantity),
        baseRequiredQty: scaledQty,
        altRequiredQty: altQty,
        requiredQty: isAlt ? altQty : scaledQty,
        baseUom: baseUom,
        selectedUom: isAlt ? altUom : baseUom,
        activeEntryMode: isAlt ? 'ALT' : 'BASE',
        unitRate: isAlt ? altRate : rate,
        baseRate: rate,
        altRate: altRate,
        rateSource: l.rateSource || 'PO_LATEST',
        isOverhead: l.isOverhead,
        totalCost: Number((scaledQty * rate).toFixed(2)),
        allocatedBatches: [],
        hasAlternateUom: hasAlt,
        alternateUom: altUom,
        baseUomQty: bQty,
        alternateUomQty: aQty,
        conversionFactor: factor
      };
    });
  }, []);

  // Resilient fallback recipe builder from raw materials master
  const generateFallbackRmLines = useCallback((tpl, plannedQty, rmMasters = rawMaterialMasters) => {
    if (!Array.isArray(rmMasters) || rmMasters.length === 0) return [];
    const sample = rmMasters.slice(0, 4);
    const scaling = (plannedQty || 2000) / 2000;
    return sample.map((rm, idx) => {
      const baseQty = Number(((idx + 1) * 25 * scaling).toFixed(4));
      const rate = Number(rm.ratePerUnit || 120);
      return {
        rmId: rm.id,
        rmCode: rm.code || `RM-00${idx + 1}`,
        rmName: rm.name,
        category: (rm.category && typeof rm.category === 'object') ? (rm.category.name || '') : (rm.category || ''),
        description: rm.description || '',
        baseTemplateQty: (idx + 1) * 25,
        baseRequiredQty: baseQty,
        altRequiredQty: baseQty,
        requiredQty: baseQty,
        baseUom: rm.consumptionUnit || 'Kg',
        selectedUom: rm.consumptionUnit || 'Kg',
        activeEntryMode: 'BASE',
        unitRate: rate,
        baseRate: rate,
        altRate: rate,
        rateSource: 'CATALOG',
        isOverhead: false,
        totalCost: Number((baseQty * rate).toFixed(2)),
        allocatedBatches: [],
        hasAlternateUom: Boolean(rm.hasAlternateUom),
        alternateUom: rm.alternateUom || null,
        baseUomQty: 1,
        alternateUomQty: 1,
        conversionFactor: 1
      };
    });
  }, [rawMaterialMasters]);

  // Robust, synchronous template selector: sets UI state immediately and fetches lines asynchronously
  const handleSelectTemplate = useCallback(async (template, customRmMasters = null, customUoms = null, customQty = null) => {
    if (!template) return;

    // Resolve template object
    let tplObj = null;
    if (typeof template === 'string') {
      tplObj = allTemplates.find(t => t.id === template || t.code === template) || { id: template, name: 'Production Template' };
    } else {
      tplObj = template;
    }

    // 1. INSTANT SYNCHRONOUS SELECTION: UI updates with zero lag
    setSelectedTemplate(tplObj);
    if (tplObj.baseId) {
      setSelectedBaseId(tplObj.baseId);
    }
    if (tplObj.wastagePct !== undefined) setWastagePct(Number(tplObj.wastagePct));
    if (tplObj.overheadPct !== undefined) setOverheadPct(Number(tplObj.overheadPct));

    const qtyToScale = customQty !== null ? customQty : totalPlannedQty;
    const rms = (customRmMasters && customRmMasters.length > 0) ? customRmMasters : rawMaterialMasters;
    const uoms = (customUoms && customUoms.length > 0) ? customUoms : uomMasters;

    // If template object already has lines in memory, populate immediately
    if (Array.isArray(tplObj.lines) && tplObj.lines.length > 0) {
      const loadedLines = buildLinesFromTemplate(tplObj, qtyToScale, rms, uoms);
      setRawMaterials(loadedLines);
    }

    // 2. Fetch full line details from backend if valid database ID
    if (tplObj.id && !String(tplObj.id).startsWith('default-tpl-')) {
      try {
        const res = await api.get(`/production/templates/${tplObj.id}`);
        const detailedTpl = res.data;
        if (detailedTpl) {
          setSelectedTemplate(detailedTpl);
          if (detailedTpl.wastagePct !== undefined) setWastagePct(Number(detailedTpl.wastagePct));
          if (detailedTpl.overheadPct !== undefined) setOverheadPct(Number(detailedTpl.overheadPct));
          const loadedLines = buildLinesFromTemplate(detailedTpl, qtyToScale, rms, uoms);
          if (loadedLines && loadedLines.length > 0) {
            setRawMaterials(loadedLines);
          }
        }
      } catch (err) {
        console.warn('Backend template lines fetch notice:', err.message);
        // Fallback: If network error or lines empty, generate resilient lines from RM masters
        setRawMaterials(prev => {
          if (prev && prev.length > 0) return prev;
          return generateFallbackRmLines(tplObj, qtyToScale, rms);
        });
      }
    } else {
      // For synthetic default templates, populate resilient lines from RM masters
      setRawMaterials(prev => {
        if (prev && prev.length > 0) return prev;
        return generateFallbackRmLines(tplObj, qtyToScale, rms);
      });
    }
  }, [allTemplates, totalPlannedQty, rawMaterialMasters, uomMasters, buildLinesFromTemplate, generateFallbackRmLines]);

  const isHydratedRef = useRef(false);
  const [hasRestoredDraft, setHasRestoredDraft] = useState(false);

  // ── Initialize Masters & Hydrate Draft or Existing Batch ──
  useEffect(() => {
    let isMounted = true;
    const init = async () => {
      try {
        if (!peekProductionMasters()) {
          setLoading(true);
        }
        const masters = await getProductionMasters();
        if (!isMounted) return;

        setBases(masters.bases || []);
        setAllTemplates(masters.templates || []);
        setProducts(masters.products || []);
        setCategories(masters.categories || []);
        setSubcategories(masters.subcategories || []);
        setRawMaterialMasters(masters.rawMaterials || []);
        setUomMasters(masters.uoms || []);

        if (isEditMode) {
          // Hydrate from Database for Edit/Draft update
          try {
            setLoadingBatch(true);
            const res = await api.get(`/production/batches-redesign/${editBatchId}`);
            const b = res.data;
            if (b && isMounted) {
              setEditingBatchNo(b.batchNumber || '');
              setEditingBatchStatus(b.status || '');
              if (b.productionDate) setProductionDate(new Date(b.productionDate).toISOString().split('T')[0]);
              else if (b.startDate) setProductionDate(new Date(b.startDate).toISOString().split('T')[0]);
              if (b.shortBatchCode || b.short_batch_code) {
                setShortBatchCode(b.shortBatchCode || b.short_batch_code);
                setShortBatchCodeCustomized(true);
              } else if (b.productionDate || b.startDate) {
                setShortBatchCode(formatDateToDDMMYY(b.productionDate || b.startDate));
              }
              if (b.shift) setShift(b.shift);
              if (b.machineLine) setMachineLine(b.machineLine);
              if (b.expiryDays) setExpiryDays(Number(b.expiryDays));
              if (b.note) setNote(b.note || '');
              if (b.baseId) setSelectedBaseId(b.baseId);
              if (b.templateId) {
                const matchTpl = (masters.templates || []).find(t => t.id === b.templateId) || { id: b.templateId, name: 'Production Template' };
                setSelectedTemplate(matchTpl);
              }
              if (b.wastagePct !== undefined) setWastagePct(Number(b.wastagePct));
              if (b.overheadPct !== undefined) setOverheadPct(Number(b.overheadPct));

              // Products
              const rawProducts = Array.isArray(b.products) && b.products.length > 0
                ? b.products
                : (Array.isArray(b.selectedProducts) && b.selectedProducts.length > 0 ? b.selectedProducts : []);
              
              let loadedProducts = [];
              if (rawProducts.length > 0) {
                loadedProducts = rawProducts.map(p => {
                  const masterProd = (masters.products || []).find(mp => mp.id === (p.productId || p.id)) || {};
                  return {
                    productId: p.productId || p.id || masterProd.id,
                    name: p.productName || p.name || masterProd.name || 'Finished Product',
                    code: p.productCode || p.code || masterProd.code || 'SKU',
                    series: p.series || masterProd.specifications?.series || masterProd.brand || 'REGULAR',
                    group: p.group || masterProd.specifications?.group || masterProd.category?.name || 'GENERAL',
                    factor: Number(p.factor || masterProd.specifications?.factor || 1.0),
                    baseName: p.baseName || masterProd.base?.name || 'Ice Cream Base',
                    plannedQty: Number(p.plannedQty || p.quantity || 100),
                    unit: formatCleanUom(p.unit || masterProd.unit?.abbreviation || masterProd.unit?.name, 'pcs', masterProd)
                  };
                });
              } else if (b.product || b.productId) {
                const masterProd = (masters.products || []).find(mp => mp.id === b.productId) || b.product || {};
                loadedProducts = [{
                  productId: b.productId || masterProd.id,
                  name: masterProd.name || 'Finished Product',
                  code: masterProd.code || 'SKU',
                  series: masterProd.specifications?.series || masterProd.brand || 'REGULAR',
                  group: masterProd.specifications?.group || masterProd.category?.name || 'GENERAL',
                  factor: Number(masterProd.specifications?.factor || 1.0),
                  baseName: masterProd.base?.name || 'Ice Cream Base',
                  plannedQty: Number(b.quantity || 100),
                  unit: formatCleanUom(masterProd.unit?.abbreviation || masterProd.unit?.name, 'pcs', masterProd)
                }];
              }
              setSelectedProducts(loadedProducts);

              // Raw Materials and Lot allocations
              if (Array.isArray(b.rmUsages) && b.rmUsages.length > 0) {
                const loadedRms = b.rmUsages.map(rm => {
                  const rmMaster = (masters.rawMaterials || []).find(m => m.id === rm.rmId || m.id === rm.rawMaterialId);
                  return {
                    rmId: rm.rmId || rm.rawMaterialId,
                    rawMaterialId: rm.rmId || rm.rawMaterialId,
                    rmCode: rm.rmCode || rm.rawMaterialCode || rmMaster?.code || '',
                    rawMaterialCode: rm.rmCode || rm.rawMaterialCode || rmMaster?.code || '',
                    rmName: rm.rmName || rm.rawMaterialName || rmMaster?.name || '',
                    rawMaterialName: rm.rmName || rm.rawMaterialName || rmMaster?.name || '',
                    requiredQty: Number(rm.requiredQty || rm.requiredQuantity || rm.allocatedQuantity || 0),
                    baseRequiredQty: Number(rm.baseRequiredQty || rm.requiredQty || 0),
                    altRequiredQty: Number(rm.altRequiredQty || rm.requiredQty || 0),
                    uom: rm.uom || rm.selectedUom || 'Kg',
                    selectedUom: rm.selectedUom || rm.uom || 'Kg',
                    baseUom: rm.baseUom || rm.uom || 'Kg',
                    activeEntryMode: rm.activeEntryMode || 'BASE',
                    unitRate: Number(rm.unitRate || rm.costPerUnit || 0),
                    totalCost: Number(rm.totalCost || 0),
                    rateSource: rm.rateSource || 'LATEST_PO',
                    hasAlternateUom: Boolean(rm.hasAlternateUom),
                    conversionFactor: Number(rm.conversionFactor || 1),
                    allocatedBatches: Array.isArray(rm.allocatedBatches) ? rm.allocatedBatches : []
                  };
                });
                setRawMaterials(loadedRms);
              }

              // Timeline Stages
              const stages = b.timelineStages || b.timeline_stages;
              if (Array.isArray(stages) && stages.length > 0) {
                setTimelineStages(stages);
              }

              // Labour
              if (b.labourCount !== undefined) setLabourCount(Number(b.labourCount));
              if (Array.isArray(b.assignedStaffIds)) setAssignedStaffIds(b.assignedStaffIds);
              if (Array.isArray(b.labourStaffDetails)) setLabourStaffDetails(b.labourStaffDetails);
            }
          } catch (fetchErr) {
            console.error('Failed to load batch for edit:', fetchErr);
            Swal.fire({
              title: 'Error Loading Batch',
              text: fetchErr.response?.data?.error || 'Could not fetch batch details for editing.',
              icon: 'error'
            });
          } finally {
            if (isMounted) setLoadingBatch(false);
          }
        } else {
          // Hydrate from persistent draft if available for new batch
          const draft = getProductionDraft();
          if (draft && (draft.selectedProducts?.length > 0 || draft.selectedBaseId || draft.rawMaterials?.length > 0 || draft.note || draft.machineLine)) {
            if (draft.productionDate) setProductionDate(draft.productionDate);
            if (draft.shift) setShift(draft.shift);
            if (draft.machineLine) setMachineLine(draft.machineLine);
            if (draft.expiryDays) setExpiryDays(Number(draft.expiryDays));
            if (draft.note) setNote(draft.note);
            if (draft.selectedBaseId) setSelectedBaseId(draft.selectedBaseId);
            if (draft.selectedTemplate) setSelectedTemplate(draft.selectedTemplate);
            if (draft.selectedCategoryId) setSelectedCategoryId(draft.selectedCategoryId);
            if (draft.selectedSubcategoryId) setSelectedSubcategoryId(draft.selectedSubcategoryId);
            if (Array.isArray(draft.selectedProducts) && draft.selectedProducts.length > 0) {
              setSelectedProducts(draft.selectedProducts);
            }
            if (Array.isArray(draft.rawMaterials) && draft.rawMaterials.length > 0) {
              setRawMaterials(draft.rawMaterials);
            } else if (draft.selectedTemplate) {
              handleSelectTemplate(draft.selectedTemplate, masters.rawMaterials, masters.uoms);
            }
            if (Array.isArray(draft.timelineStages) && draft.timelineStages.length > 0) {
              setTimelineStages(draft.timelineStages);
            }
            if (draft.labourCount !== undefined) setLabourCount(Number(draft.labourCount));
            if (Array.isArray(draft.assignedStaffIds)) setAssignedStaffIds(draft.assignedStaffIds);
            if (Array.isArray(draft.labourStaffDetails)) setLabourStaffDetails(draft.labourStaffDetails);
            if (draft.wastagePct !== undefined) setWastagePct(Number(draft.wastagePct));
            if (draft.overheadPct !== undefined) setOverheadPct(Number(draft.overheadPct));
            setHasRestoredDraft(true);
          } else {
            // Default initial selection if no draft exists
            const activeBases = (masters.bases || []).filter(b => b.status === 'ACTIVE' || !b.status);
            if (activeBases.length > 0) {
              const icb = activeBases.find(b => (b.code || '').toUpperCase() === 'ICB') || activeBases[0];
              setSelectedBaseId(icb.id);

              const matchTpl = (masters.templates || []).find(t => t.baseId === icb.id && (t.status === 'ACTIVE' || !t.status)) || masters.templates[0];
              if (matchTpl) {
                handleSelectTemplate(matchTpl, masters.rawMaterials, masters.uoms, 2000);
              }
            }
          }
        }
      } catch (err) {
        console.error('Failed to initialize masters:', err);
      } finally {
        if (isMounted) {
          setLoading(false);
          isHydratedRef.current = true;
        }
      }
    };

    init();
    return () => { isMounted = false; };
  }, [isEditMode, editBatchId]); // Run on mount or editBatchId change

  // Auto-save draft on user edits (debounced) - only when creating new batch
  useEffect(() => {
    if (!isHydratedRef.current || isEditMode) return;
    const currentDraft = {
      productionDate,
      shift,
      machineLine,
      expiryDays,
      note,
      selectedBaseId,
      selectedTemplate,
      selectedCategoryId,
      selectedSubcategoryId,
      selectedProducts,
      rawMaterials,
      timelineStages,
      labourCount,
      assignedStaffIds,
      labourStaffDetails,
      wastagePct,
      overheadPct
    };
    saveProductionDraft(currentDraft, 'STANDARD');
  }, [
    isEditMode,
    productionDate, shift, machineLine, expiryDays, note,
    selectedBaseId, selectedTemplate, selectedCategoryId, selectedSubcategoryId,
    selectedProducts, rawMaterials, timelineStages, labourCount,
    assignedStaffIds, labourStaffDetails, wastagePct, overheadPct
  ]);

  // Synchronous flush before switching mode
  const handleSwitchMode = (targetPath, targetMode) => {
    if (!isEditMode) {
      flushProductionDraft({
        productionDate,
        shift,
        machineLine,
        expiryDays,
        note,
        selectedBaseId,
        selectedTemplate,
        selectedCategoryId,
        selectedSubcategoryId,
        selectedProducts,
        rawMaterials,
        timelineStages,
        labourCount,
        assignedStaffIds,
        labourStaffDetails,
        wastagePct,
        overheadPct
      }, targetMode);
    }
    navigate(targetPath);
  };

  const handleResetDraft = () => {
    if (isEditMode) {
      window.location.reload();
      return;
    }
    clearProductionDraft();
    setHasRestoredDraft(false);
    setSelectedProducts([]);
    setNote('');
    const activeBases = bases.filter(b => b.status === 'ACTIVE' || !b.status);
    if (activeBases.length > 0) {
      const icb = activeBases.find(b => (b.code || '').toUpperCase() === 'ICB') || activeBases[0];
      setSelectedBaseId(icb.id);
      const matchTpl = allTemplates.find(t => t.baseId === icb.id && (t.status === 'ACTIVE' || !t.status)) || allTemplates[0];
      if (matchTpl) {
        handleSelectTemplate(matchTpl, rawMaterialMasters, uomMasters, 2000);
      }
    }
  };

  // Templates filtered by selected base with automatic fallback synthesized template
  const templatesForSelectedBase = useMemo(() => {
    if (!selectedBaseId) return [];
    const directMatches = allTemplates.filter(t => t.baseId === selectedBaseId && (t.status === 'ACTIVE' || !t.status));
    if (directMatches.length > 0) return directMatches;

    // Resilient fallback: If no template in database for this base yet, synthesize a valid default template
    const currentBase = bases.find(b => b.id === selectedBaseId);
    if (!currentBase) return [];

    return [{
      id: `default-tpl-${currentBase.id}`,
      code: `TPL-${(currentBase.code || 'BASE').toUpperCase()}-01`,
      name: `${currentBase.name} Standard Formulation`,
      description: currentBase.description || `Standard production formula for ${currentBase.name}`,
      baseId: currentBase.id,
      baseName: currentBase.name,
      baseCode: currentBase.code,
      outputQty: 2000,
      outputUom: 'Nos',
      grandTotal: 18500,
      status: 'ACTIVE',
      lines: []
    }];
  }, [allTemplates, selectedBaseId, bases]);

  const selectedBaseName = useMemo(() => {
    return bases.find(b => b.id === selectedBaseId)?.name || 'Ice Cream Base';
  }, [bases, selectedBaseId]);

  const selectedBase = useMemo(() => {
    return bases.find(b => b.id === selectedBaseId) || null;
  }, [bases, selectedBaseId]);

  // When user switches base in Card 2
  const handleSelectBase = (baseId) => {
    setSelectedBaseId(baseId);
    const directMatches = allTemplates.filter(t => t.baseId === baseId && (t.status === 'ACTIVE' || !t.status));
    if (directMatches.length > 0) {
      handleSelectTemplate(directMatches[0]);
    } else {
      const currentBase = bases.find(b => b.id === baseId);
      const defaultTpl = {
        id: `default-tpl-${baseId}`,
        code: `TPL-${(currentBase?.code || 'BASE').toUpperCase()}-01`,
        name: `${currentBase?.name || 'Base'} Standard Formulation`,
        description: currentBase?.description || 'Standard production formula',
        baseId: baseId,
        baseName: currentBase?.name || 'Base',
        baseCode: currentBase?.code || '',
        outputQty: 2000,
        outputUom: 'Nos',
        grandTotal: 18500,
        status: 'ACTIVE',
        lines: []
      };
      handleSelectTemplate(defaultTpl);
    }
  };

  // Auto-scale raw materials whenever totalPlannedQty changes
  useEffect(() => {
    if (!selectedTemplate) return;
    const templateOutput = Number(selectedTemplate.outputQty || 2000);
    const scalingFactor = (totalPlannedQty || 2000) / templateOutput;

    setRawMaterials(prev => {
      return prev.map(line => {
        const baseQ = line.baseTemplateQty !== undefined ? line.baseTemplateQty : (line.baseRequiredQty || line.requiredQty);
        const newBaseQty = Number((baseQ * scalingFactor).toFixed(4));
        const factor = Number(line.conversionFactor || 1);
        const newAltQty = Number((newBaseQty * factor).toFixed(3));
        const isAlt = line.activeEntryMode === 'ALT';
        const rate = isAlt ? Number(line.altRate || 0) : Number(line.baseRate || line.unitRate || 0);
        const currentQty = isAlt ? newAltQty : newBaseQty;

        return {
          ...line,
          baseRequiredQty: newBaseQty,
          altRequiredQty: newAltQty,
          requiredQty: currentQty,
          totalCost: Number((currentQty * rate).toFixed(2))
        };
      });
    });
  }, [totalPlannedQty, selectedTemplate]);

  // Live Refresh Prices from PO
  const handleRefreshPrices = async () => {
    try {
      setRefreshingPrices(true);
      const updated = await Promise.all(
        rawMaterials.map(async (rm) => {
          if (rm.isOverhead) return rm;
          try {
            const res = await api.get(`/purchase/live-rate?rawMaterialId=${rm.rmId}&targetUom=${rm.baseUom || rm.selectedUom}`);
            if (res.data && res.data.rate > 0) {
              const newBaseRate = Number(res.data.rate);
              const factor = Number(rm.conversionFactor || 1);
              const newAltRate = factor > 0 ? Number((newBaseRate / factor).toFixed(4)) : newBaseRate;
              const isAlt = rm.activeEntryMode === 'ALT';
              const currentRate = isAlt ? newAltRate : newBaseRate;
              const currentQty = isAlt ? Number(rm.altRequiredQty || rm.requiredQty || 0) : Number(rm.baseRequiredQty || rm.requiredQty || 0);

              return {
                ...rm,
                baseRate: newBaseRate,
                altRate: newAltRate,
                unitRate: currentRate,
                rateWithoutTax: Number(res.data.rateWithoutTax ?? newBaseRate),
                rateWithTax: Number(res.data.rateWithTax ?? newBaseRate),
                gstPercentage: Number(res.data.gstPercentage || 0),
                gstApplicable: Boolean(res.data.gstApplicable),
                rateSource: res.data.source || 'PO_LATEST',
                totalCost: Number((currentQty * currentRate).toFixed(2))
              };
            }
          } catch {
            // retain existing rate
          }
          return rm;
        })
      );
      setRawMaterials(updated);
      Swal.fire({ title: 'Refreshed', text: 'Live rates fetched from Purchase Orders.', icon: 'success', timer: 1500 });
    } finally {
      setRefreshingPrices(false);
    }
  };

  // Live Costing Totals
  const costingTotals = useMemo(() => {
    let sub = 0;
    rawMaterials.forEach(rm => {
      sub += Number(rm.totalCost || 0);
    });
    const wAmt = Number(((sub * wastagePct) / 100).toFixed(2));
    const oAmt = Number(((sub * overheadPct) / 100).toFixed(2));
    const grand = Number((sub + wAmt + oAmt).toFixed(2));
    const perUnit = totalPlannedQty > 0 ? Number((grand / totalPlannedQty).toFixed(2)) : 0;
    return {
      subTotal: sub,
      wastageAmt: wAmt,
      overheadAmt: oAmt,
      grandTotal: grand,
      costPerUnit: perUnit
    };
  }, [rawMaterials, wastagePct, overheadPct, totalPlannedQty]);

  // Stage durations total calculation
  const totalDurationMinutes = useMemo(() => {
    return timelineStages.reduce((acc, s) => {
      const m = Number(s.durationMonths || 0) * 30 * 24 * 60;
      const d = Number(s.durationDays || 0) * 24 * 60;
      const h = Number(s.durationHours || 0) * 60;
      const min = Number(s.durationMinutes || 0);
      return acc + m + d + h + min;
    }, 0);
  }, [timelineStages]);

  const totalDurationStr = useMemo(() => {
    if (totalDurationMinutes === 0) return '0 mins';
    const hrs = Math.floor(totalDurationMinutes / 60);
    const mins = totalDurationMinutes % 60;
    if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
    if (hrs > 0) return `${hrs}h`;
    return `${mins}m`;
  }, [totalDurationMinutes]);

  // Lot Allocation Status
  const requiredRmLines = useMemo(() => {
    return rawMaterials.filter(rm => !rm.isOverhead);
  }, [rawMaterials]);

  const allocatedRmLines = useMemo(() => {
    return requiredRmLines.filter(rm => {
      const totalAllocated = (rm.allocatedBatches || []).reduce((acc, b) => acc + Number(b.allocatedQty || 0), 0);
      const req = Number(rm.requiredQty || 0);
      return totalAllocated >= req && req > 0;
    });
  }, [requiredRmLines]);

  const areRawMaterialsAllocated = useMemo(() => {
    if (requiredRmLines.length === 0) return false;
    return allocatedRmLines.length === requiredRmLines.length;
  }, [requiredRmLines, allocatedRmLines]);

  // Product Selection handler
  const handleSelectProduct = (product) => {
    if (selectedProducts.some(p => p.productId === product.id)) {
      return;
    }

    const series = product.specifications?.series || product.series || 'REGULAR';
    const group = product.specifications?.group || product.group || 'GENERAL';
    const factor = Number(product.specifications?.factor || product.factor || 1);
    const baseName = product.specifications?.baseName || product.baseName || selectedBaseName;

    const newProd = {
      productId: product.id,
      name: product.name,
      code: product.code,
      series,
      group,
      factor,
      baseName,
      plannedQty: 2000,
      unit: formatCleanUom(product.unit?.abbreviation || product.unit?.name || product.unit, 'pcs', product)
    };

    setSelectedProducts(prev => [...prev, newProd]);

    if (product.baseId && bases.some(b => b.id === product.baseId)) {
      setSelectedBaseId(product.baseId);
    }

    const prodStages = product.workflow_stages || product.specifications?.workflow_stages || product.specifications?.timelineStages;
    if (Array.isArray(prodStages) && prodStages.length > 0) {
      setTimelineStages(prodStages);
    }

    // Ensure formulation is immediately loaded
    if (!selectedTemplate || rawMaterials.length === 0) {
      const matchTpl = allTemplates.find(t => (product.baseId && t.baseId === product.baseId) || t.baseId === selectedBaseId) || allTemplates[0];
      if (matchTpl) {
        handleSelectTemplate(matchTpl);
      }
    }

    const latestRatios = product.specifications?.latestActualFormulation;
    if (Array.isArray(latestRatios) && latestRatios.length > 0) {
      setLearnedFormulationNotice({
        productName: product.name,
        lastYield: product.specifications?.latestActualYield,
        lastRef: product.specifications?.lastBatchReference,
        ratios: latestRatios
      });

      setRawMaterials(prev => {
        return prev.map(line => {
          const matched = latestRatios.find(r => r.rmId === line.rmId);
          if (matched && Number(matched.singlePieceRatio) > 0) {
            const singleRatio = Number(matched.singlePieceRatio);
            const newRequired = Number((singleRatio * totalPlannedQty).toFixed(4));
            const rate = Number(line.unitRate || line.baseRate || 0);
            return {
              ...line,
              baseRequiredQty: newRequired,
              requiredQty: newRequired,
              learnedSingleRatio: singleRatio,
              totalCost: Number((newRequired * rate).toFixed(2))
            };
          }
          return line;
        });
      });
    }
  };

  // Handler for product updates
  const handleUpdateProducts = (newProducts) => {
    setSelectedProducts(newProducts);
    if (newProducts.length > 0 && (!selectedTemplate || rawMaterials.length === 0)) {
      const matchTpl = templatesForSelectedBase[0] || allTemplates[0];
      if (matchTpl) {
        handleSelectTemplate(matchTpl);
      }
    }
  };

  // ── READINESS CHECKLIST CRITERIA ──
  const isPlanTargetSet = Boolean(productionDate && shift);
  const isBaseAndTemplateChosen = Boolean(selectedBaseId && selectedTemplate);
  const isProductAdded = selectedProducts.length > 0;
  const areStageDurationsSet = timelineStages.length > 0 && timelineStages.every(s => {
    const total = Number(s.durationMonths || 0) + Number(s.durationDays || 0) + Number(s.durationHours || 0) + Number(s.durationMinutes || 0);
    return total > 0;
  });
  const isStaffAssigned = labourCount > 0 && assignedStaffIds.length === labourCount;
  
  const isReadyToStart = Boolean(productionDate && shift && selectedBaseId && selectedTemplate);

  // Handle Save Batch
  const handleSave = async (targetStatus = 'Draft') => {
    // Start Production validation: Date, Shift, Base, Template
    if (targetStatus === 'In Progress') {
      const missingFields = [];
      if (!productionDate) missingFields.push('Date (Step 1)');
      if (!shift) missingFields.push('Shift (Step 1)');
      if (!selectedBaseId) missingFields.push('Base Recipe (Step 2)');
      if (!selectedTemplate) missingFields.push('Production Template (Step 2)');

      if (missingFields.length > 0) {
        Swal.fire({
          title: 'Mandatory Fields Missing',
          html: `<p class="text-sm">Please complete the following mandatory fields to start production:</p><ul class="mt-2 text-xs font-semibold text-rose-600 list-disc list-inside">${missingFields.map(f => `<li>${f}</li>`).join('')}</ul>`,
          icon: 'warning'
        });
        return;
      }
    }

    const payload = {
      productionType: 'STANDARD',
      orderId: linkedSalesOrder?.id || salesOrderIdFromUrl || null,
      batchNumber: `BAT-${Date.now().toString().slice(-6)}`,
      shortBatchCode: shortBatchCode || formatDateToDDMMYY(productionDate),
      productionDate,
      startDate: productionDate,
      shift,
      machineLine,
      expiryDays,
      note,
      status: 'Draft', // Save draft first, then transition via /start
      baseId: selectedBaseId || null,
      templateId: selectedTemplate?.id || null,
      products: selectedProducts.map(p => ({
        productId: p.productId,
        name: p.name,
        code: p.code,
        plannedQty: Number(p.plannedQty || 0),
        unit: p.unit,
        series: p.series,
        group: p.group,
        factor: p.factor
      })),
      selectedProducts: selectedProducts.map(p => ({
        productId: p.productId,
        name: p.name,
        code: p.code,
        plannedQty: Number(p.plannedQty || 0),
        unit: p.unit,
        series: p.series,
        group: p.group,
        factor: p.factor
      })),
      quantity: totalPlannedQty,
      totalPlannedQty,
      wastagePct,
      wastageAmt: costingTotals.wastageAmt,
      overheadPct,
      overheadAmt: costingTotals.overheadAmt,
      subTotal: costingTotals.subTotal,
      grandTotal: costingTotals.grandTotal,
      costPerUnit: costingTotals.costPerUnit,
      rawMaterials: rawMaterials.map(rm => ({
        rmId: rm.rmId,
        rawMaterialId: rm.rmId,
        rmCode: rm.rmCode,
        rawMaterialCode: rm.rmCode,
        rmName: rm.rmName,
        rawMaterialName: rm.rmName,
        requiredQty: Number(rm.requiredQty || 0),
        baseRequiredQty: Number(rm.baseRequiredQty || rm.requiredQty || 0),
        altRequiredQty: Number(rm.altRequiredQty || rm.requiredQty || 0),
        uom: rm.selectedUom || rm.baseUom || 'kg',
        selectedUom: rm.selectedUom || rm.baseUom || 'kg',
        baseUom: rm.baseUom || 'kg',
        activeEntryMode: rm.activeEntryMode,
        unitRate: Number(rm.unitRate || 0),
        totalCost: Number(rm.totalCost || 0),
        rateSource: rm.rateSource,
        hasAlternateUom: rm.hasAlternateUom,
        conversionFactor: Number(rm.conversionFactor || 1),
        allocatedBatches: rm.allocatedBatches || []
      })),
      timelineStages,
      totalDurationMinutes,
      labourCount,
      assignedStaffIds,
      labourStaffDetails
    };

    try {
      setSaving(true);
      let targetBatchId = editBatchId;

      if (isEditMode) {
        const updateRes = await api.put(`/production/standard/${editBatchId}/draft`, payload).catch(() =>
          api.put(`/production/batches-redesign/${editBatchId}`, payload)
        );
        targetBatchId = updateRes.data?.id || editBatchId;
      } else {
        const createRes = await api.post('/production/standard', payload).catch(() =>
          api.post('/production/batches-redesign', payload)
        );
        targetBatchId = createRes.data?.id || createRes.data?.batch?.id;
        clearProductionDraft();
      }

      if (targetStatus === 'In Progress') {
        // Call /start endpoint to move DRAFT -> IN_PROGRESS and pre-create RM lines
        await api.post(`/production/standard/${targetBatchId}/start`).catch(() =>
          api.patch(`/production/batches-redesign/${targetBatchId}/status`, { status: 'In Progress' })
        );

        Swal.fire({
          title: 'Production Started on Floor!',
          text: `Batch launched on factory floor. Opening Evaporation & Mould Execution Cockpit...`,
          icon: 'success',
          timer: 1600
        });
        navigate(targetBatchId ? `/production/standard?cockpitBatchId=${targetBatchId}` : '/production/standard');
      } else {
        Swal.fire({
          title: isEditMode ? 'Draft Batch Updated!' : 'Standard Batch Draft Saved!',
          text: `Standard Production batch successfully saved as draft. You can continue editing at any time.`,
          icon: 'success',
          timer: 1800
        });
        navigate('/production/standard');
      }
    } catch (err) {
      console.error('Failed to save standard batch:', err);
      const msg = err.response?.data?.message || err.response?.data?.error || 'Failed to save standard production batch.';
      Swal.fire({ title: 'Error', text: msg, icon: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#F4F5F8] dark:bg-slate-950 font-['Plus_Jakarta_Sans',sans-serif] text-slate-800 dark:text-slate-100 pb-20">
      
      {/* ── 1) STICKY HEADER (72px, 100% full screen width) ── */}
      <header className="sticky top-0 z-40 h-[72px] w-full bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-[#E3E6EC] dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between shadow-xs">
        <div className="flex items-center gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate('/production/standard')}
            className="w-10 h-10 p-0 rounded-[10px] border border-[#E3E6EC] dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
            title="Back to Standard Production List"
          >
            <ArrowLeft className="w-4 h-4 text-slate-600 dark:text-slate-300" />
          </Button>

          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
                {isEditMode ? 'Edit Standard Production Batch' : 'Standard Production Batch'}
              </h1>
              {isEditMode ? (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-amber-50 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                  EDITING DRAFT {editingBatchNo ? `• #${editingBatchNo}` : ''}
                </span>
              ) : (
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/80 text-[#4F46E5] dark:text-indigo-300 border border-indigo-200/60 dark:border-indigo-800/60">
                  SAP MODEL COCKPIT
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isEditMode ? 'Modify formulation, quantities, lots, stages and update batch' : 'Manufacture goods to recipe specifications with live lot tracking'}
            </p>
          </div>
        </div>

        {/* Right side action buttons */}
        <div className="flex items-center gap-2.5 shrink-0">
          <Button
            type="button"
            variant="ghost"
            onClick={() => navigate('/production/standard')}
            className="h-[44px] px-4 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 rounded-[10px] cursor-pointer"
          >
            Cancel
          </Button>

          <Button
            type="button"
            variant="outline"
            disabled={saving || loadingBatch}
            onClick={() => handleSave('Draft')}
            className="h-[44px] px-4 text-xs font-bold border-[#E3E6EC] dark:border-slate-800 rounded-[10px] text-slate-700 dark:text-slate-200 hover:bg-slate-50 cursor-pointer"
          >
            <Save className="w-4 h-4 mr-1.5" />
            <span>{isEditMode ? 'Update Draft' : 'Save Draft'}</span>
          </Button>

          <Button
            type="button"
            disabled={saving || loadingBatch || !isReadyToStart}
            onClick={() => handleSave('In Progress')}
            className={`h-[44px] px-5 text-xs font-bold rounded-[10px] shadow-xs flex items-center gap-1.5 transition-all ${
              isReadyToStart && !loadingBatch
                ? 'bg-[#4F46E5] hover:bg-[#4338CA] text-white cursor-pointer ring-2 ring-indigo-500/20'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed opacity-60'
            }`}
          >
            <Play className="w-4 h-4 fill-current" />
            <span>{isEditMode ? 'Update & Start Production' : 'Start Production'}</span>
          </Button>
        </div>
      </header>

      {/* Loading banner when fetching batch */}
      {loadingBatch && (
        <div className="w-full bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-800/50 px-4 py-2 flex items-center justify-center gap-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
          <RefreshCw className="w-4 h-4 animate-spin text-amber-600" />
          <span>Fetching batch details from database for editing...</span>
        </div>
      )}

      {/* ── WORKFLOW STEP TRACKER (Numbered 1 to 6) ── */}
      <div className="w-full bg-white dark:bg-slate-900 border-b border-[#E3E6EC] dark:border-slate-800 px-4 sm:px-6 py-2.5">
        <div className="flex items-center gap-2 sm:gap-4 overflow-x-auto text-xs font-bold text-slate-600 dark:text-slate-300 no-scrollbar">
          
          {/* Step 1: Shift & Date */}
          <div className="flex items-center gap-2 shrink-0">
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
              isPlanTargetSet ? 'bg-[#0F7B5F] text-white' : 'bg-[#4F46E5] text-white'
            }`}>
              {isPlanTargetSet ? '✓' : '1'}
            </span>
            <span className={isPlanTargetSet ? 'text-[#0F7B5F]' : 'text-slate-900 dark:text-white'}>
              1. Date &amp; Shift
            </span>
          </div>

          <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />

          {/* Step 2: Base & Template */}
          <div className="flex items-center gap-2 shrink-0">
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
              isBaseAndTemplateChosen ? 'bg-[#0F7B5F] text-white' : isPlanTargetSet ? 'bg-[#4F46E5] text-white' : 'bg-slate-200 text-slate-500'
            }`}>
              {isBaseAndTemplateChosen ? '✓' : '2'}
            </span>
            <span className={isBaseAndTemplateChosen ? 'text-[#0F7B5F]' : isPlanTargetSet ? 'text-slate-900 dark:text-white' : 'text-slate-400'}>
              2. Base &amp; Template
            </span>
          </div>

          <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />

          {/* Step 3: Raw Material Formulation & Lots */}
          <div className="flex items-center gap-2 shrink-0">
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
              areRawMaterialsAllocated ? 'bg-[#0F7B5F] text-white' : isBaseAndTemplateChosen ? 'bg-[#4F46E5] text-white' : 'bg-slate-200 text-slate-500'
            }`}>
              {areRawMaterialsAllocated ? '✓' : '3'}
            </span>
            <span className={areRawMaterialsAllocated ? 'text-[#0F7B5F]' : isBaseAndTemplateChosen ? 'text-slate-900 dark:text-white' : 'text-slate-400'}>
              3. Formulation &amp; Lots
            </span>
          </div>

          <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />

          {/* Step 4: Factory Stages Palette & Timeline */}
          <div className="flex items-center gap-2 shrink-0">
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
              areStageDurationsSet ? 'bg-[#0F7B5F] text-white' : areRawMaterialsAllocated ? 'bg-[#4F46E5] text-white' : 'bg-slate-200 text-slate-500'
            }`}>
              {areStageDurationsSet ? '✓' : '4'}
            </span>
            <span className={areStageDurationsSet ? 'text-[#0F7B5F]' : areRawMaterialsAllocated ? 'text-slate-900 dark:text-white' : 'text-slate-400'}>
              4. Factory Stages
            </span>
          </div>

          <ChevronRight className="w-3.5 h-3.5 text-slate-300 shrink-0" />

          {/* Step 5: Review & Staff */}
          <div className="flex items-center gap-2 shrink-0">
            <span className={`w-6 h-6 rounded-full flex items-center justify-center text-[11px] font-bold ${
              isStaffAssigned ? 'bg-[#0F7B5F] text-white' : areStageDurationsSet ? 'bg-[#4F46E5] text-white' : 'bg-slate-200 text-slate-500'
            }`}>
              {isStaffAssigned ? '✓' : '5'}
            </span>
            <span className={isStaffAssigned ? 'text-[#0F7B5F]' : areStageDurationsSet ? 'text-slate-900 dark:text-white' : 'text-slate-400'}>
              5. Staff &amp; Review
            </span>
          </div>
        </div>
      </div>

      {/* ── FULL SCREEN CONTENT WRAPPER ── */}
      <main className="w-full px-4 sm:px-6 py-6 space-y-6">

        {/* ── TOP BADGE & WORKSTATION STATUS ── */}
        <div className="flex items-center justify-between pb-1 flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <span className="px-3.5 py-1.5 rounded-[8px] bg-[#4F46E5] text-white font-bold text-xs shadow-xs flex items-center gap-1.5">
              <Factory className="w-3.5 h-3.5" />
              <span>Standard Batch Run</span>
            </span>
          </div>

          <div className="flex items-center gap-3">
            {hasRestoredDraft && (
              <div className="flex items-center gap-2 px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/50 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 shadow-2xs">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <span>Auto-saved Draft Loaded</span>
                <button
                  type="button"
                  onClick={handleResetDraft}
                  className="ml-1 text-[10px] underline hover:text-emerald-900 dark:hover:text-emerald-100 cursor-pointer font-bold"
                  title="Clear draft and restore initial defaults"
                >
                  Reset
                </button>
              </div>
            )}
            <div className="text-xs font-semibold text-slate-500">
              Workstation Mode: <strong className="text-[#4F46E5]">STANDARD FORMULATION</strong>
            </div>
          </div>
        </div>

        {/* ── TOP SECTION: STEP 1 & STEP 2 (LEFT) + BATCH SUMMARY & STAFF (RIGHT SIDEBAR) ── */}
        <div className="grid grid-cols-1 xl:grid-cols-[1fr_380px] gap-5 items-start">
          
          {/* ── LEFT COLUMN: STEP 1 & STEP 2 ── */}
          <div className="space-y-5">
            
            {/* Step 1: Shift & Date Parameters */}
            <div className="bg-white dark:bg-slate-900 border border-[#E3E6EC] dark:border-slate-800 rounded-[12px] p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E3E6EC] dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-[#4F46E5] text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                    1
                  </span>
                  <div>
                    <h2 className="font-bold text-base text-slate-900 dark:text-white">
                      Shift &amp; Date Parameters
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Configure execution schedule, line assignment, and shelf life
                    </p>
                  </div>
                </div>

                <span className="text-xs font-mono font-bold px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                  {shift} Shift
                </span>
              </div>

              {/* 5-column responsive grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-5 gap-3.5">
                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Production Date <span className="text-rose-500">*</span>
                  </Label>
                  <Input
                    type="date"
                    value={productionDate}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setProductionDate(nextDate);
                      if (!shortBatchCodeCustomized) {
                        setShortBatchCode(formatDateToDDMMYY(nextDate));
                      }
                    }}
                    className="h-[44px] rounded-[10px] text-xs font-bold border-[#E3E6EC]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Day Batch No (DDMMYY)
                  </Label>
                  <Input
                    type="text"
                    value={shortBatchCode}
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, '');
                      setShortBatchCode(v);
                      setShortBatchCodeCustomized(true);
                    }}
                    placeholder="e.g. 121126"
                    className="h-[44px] rounded-[10px] text-xs font-mono font-black text-indigo-700 dark:text-indigo-300 border-[#E3E6EC]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Floor Shift <span className="text-rose-500">*</span>
                  </Label>
                  <select
                    value={shift}
                    onChange={(e) => setShift(e.target.value)}
                    className="w-full h-[44px] px-3 bg-white dark:bg-slate-900 border border-[#E3E6EC] dark:border-slate-800 rounded-[10px] text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#4F46E5] cursor-pointer"
                  >
                    <option value="Morning">Morning (06:00 - 14:00)</option>
                    <option value="Evening">Evening (14:00 - 22:00)</option>
                    <option value="Night">Night (22:00 - 06:00)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Processing Line
                  </Label>
                  <Input
                    value={machineLine}
                    onChange={(e) => setMachineLine(e.target.value)}
                    placeholder="e.g. Main Line 1"
                    className="h-[44px] rounded-[10px] text-xs font-bold border-[#E3E6EC]"
                  />
                </div>

                <div className="space-y-1.5">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Shelf Life (Days)
                  </Label>
                  <Input
                    type="number"
                    min="1"
                    value={Number(expiryDays) === 0 ? '' : expiryDays}
                    placeholder="0"
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => {
                      const clean = e.target.value.replace(/^0+(?=\d)/, '');
                      setExpiryDays(clean === '' ? 0 : Number(clean));
                    }}
                    className="h-[44px] rounded-[10px] text-xs font-mono font-bold border-[#E3E6EC]"
                  />
                </div>
              </div>
            </div>

            {/* Step 2: Base master & template */}
            <div className="bg-white dark:bg-slate-900 border border-[#E3E6EC] dark:border-slate-800 rounded-[12px] p-5 shadow-xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E3E6EC] dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-full bg-[#4F46E5] text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                    2
                  </span>
                  <div>
                    <h2 className="font-bold text-base text-slate-900 dark:text-white">
                      Base master &amp; template
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Choose recipe base master formula and production template
                    </p>
                  </div>
                </div>

                <span className="text-xs font-semibold text-slate-500">
                  {bases.length} bases available
                </span>
              </div>

              {/* 4 selectable base cards */}
              <ProductionBasePicker
                bases={bases}
                selectedBaseId={selectedBaseId}
                onSelectBase={handleSelectBase}
              />

              {/* Production Template row */}
              <ProductionTemplatePicker
                templates={templatesForSelectedBase}
                selectedTemplateId={selectedTemplate?.id || (typeof selectedTemplate === 'string' ? selectedTemplate : '')}
                onSelectTemplate={handleSelectTemplate}
                selectedBaseName={selectedBaseName}
              />
            </div>

          </div>

          {/* ── RIGHT SIDEBAR (STICKY, TOP: 92px): BATCH SUMMARY & LABOUR STAFF ── */}
          <aside className="space-y-5 xl:sticky xl:top-[92px]">
            
            {/* ── SEARCHABLE SALES ORDER DEMAND DROPDOWN ── */}
            {openSalesOrdersList.length > 0 && (
              <div ref={soDropdownRef} className="relative bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-800/80 rounded-2xl p-3.5 shadow-xs space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase text-amber-800 dark:text-amber-400 flex items-center gap-1.5">
                    <ShoppingCart className="w-3.5 h-3.5 text-amber-600" />
                    Load Sales Order Demand
                  </span>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300 font-bold border border-amber-200 dark:border-amber-800">
                    {ordersNeedingProduction.length} Needing Production
                  </span>
                </div>

                {/* Dropdown Trigger */}
                <div
                  onClick={() => setSoDropdownOpen(!soDropdownOpen)}
                  className="w-full min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-200 flex items-center justify-between gap-2 cursor-pointer hover:border-amber-400 transition-colors shadow-3xs"
                >
                  {linkedSalesOrder ? (
                    <div className="flex items-center gap-1.5 truncate">
                      <span className="font-mono font-bold text-amber-700 dark:text-amber-400 shrink-0">
                        SO #{linkedSalesOrder.docNo || linkedSalesOrder.referenceNo}
                      </span>
                      <span className="text-slate-400">•</span>
                      <span className="truncate">{linkedSalesOrder.customer?.name || linkedSalesOrder.customerName || 'Customer'}</span>
                      {linkedSalesOrder.customer?.phone && (
                        <>
                          <span className="text-slate-400">•</span>
                          <span className="text-slate-500 font-mono text-[10px] flex items-center gap-0.5 shrink-0">
                            <Phone className="w-2.5 h-2.5 text-slate-400" />
                            {linkedSalesOrder.customer.phone}
                          </span>
                        </>
                      )}
                    </div>
                  ) : (
                    <span className="text-slate-400">
                      Search &amp; select open sales order...
                    </span>
                  )}
                  <ChevronDown className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${soDropdownOpen ? 'rotate-180' : ''}`} />
                </div>

                {/* Dropdown Menu Panel */}
                {soDropdownOpen && (
                  <div className="absolute left-0 right-0 top-full mt-1.5 z-50 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden animate-in fade-in-50 zoom-in-95 duration-100">
                    {/* Search Input Bar */}
                    <div className="p-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70">
                      <div className="relative">
                        <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <Input
                          autoFocus
                          type="text"
                          placeholder="Search Order ID, Phone #, Customer Name, or Qty..."
                          value={soSearchQuery}
                          onChange={(e) => setSoSearchQuery(e.target.value)}
                          className="h-8 pl-8 pr-7 text-xs rounded-lg border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus-visible:ring-1 focus-visible:ring-amber-500"
                        />
                        {soSearchQuery && (
                          <button
                            type="button"
                            onClick={() => setSoSearchQuery('')}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Results List */}
                    <div className="max-h-64 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 p-1">
                      {filteredSalesOrders.length > 0 ? (
                        filteredSalesOrders.map((so) => {
                          const isSelected = linkedSalesOrder?.id === so.id;
                          const custPhone = so.customer?.phone || so.customer?.mobile || so.customerPhone || so.customerMobile || '';
                          const itemsCount = so.items?.length || 0;
                          const totalOrderedQty = (so.items || []).reduce((sum, it) => sum + Number(it.quantity || 0), 0);
                          const shortfallCount = (so.items || []).filter(it => {
                            const pId = it.productId || it.product?.id || it.id;
                            const p = products.find(prod => prod.id === pId) || it.product || {};
                            const stock = Number(p.currentStock ?? p.current_stock ?? p.stock ?? 0);
                            const demanded = Number(it.shortfallQty > 0 ? it.shortfallQty : (it.quantity || 0));
                            return demanded > stock;
                          }).length;

                          return (
                            <div
                              key={so.id}
                              onClick={() => handleSelectSalesOrderFromDropdown(so)}
                              className={`p-2.5 rounded-xl cursor-pointer transition-all flex flex-col gap-1.5 ${
                                isSelected
                                  ? 'bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700'
                                  : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono font-bold text-xs text-amber-700 dark:text-amber-400 flex items-center gap-1">
                                  <span>SO #{so.docNo || so.referenceNo}</span>
                                  {isSelected && <Check className="w-3.5 h-3.5 text-emerald-600" />}
                                </span>
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold border border-slate-200 dark:border-slate-700">
                                  Ordered: {totalOrderedQty} pcs ({itemsCount} items)
                                </span>
                              </div>

                              <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                                <span className="font-semibold truncate max-w-[190px]" title={so.customer?.name || so.customerName}>
                                  {so.customer?.name || so.customerName || 'Customer'}
                                </span>
                                {custPhone ? (
                                  <span className="font-mono text-[10px] text-slate-500 flex items-center gap-1">
                                    <Phone className="w-2.5 h-2.5 text-slate-400" />
                                    {custPhone}
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-slate-400 italic">No phone</span>
                                )}
                              </div>

                              <div className="flex items-center gap-1.5 text-[9.5px]">
                                <span className="px-1.5 py-0.2 rounded bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300 font-bold border border-rose-200 dark:border-rose-800">
                                  ⚠️ {shortfallCount} item(s) need production
                                </span>
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="p-4 text-center text-xs text-slate-400">
                          {openSalesOrdersList.length === 0
                            ? 'No open sales orders found.'
                            : ordersNeedingProduction.length === 0
                              ? '✓ All open sales orders have 100% warehouse stock (no production needed).'
                              : `No matching sales orders found for "${soSearchQuery}".`}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ── SALES ORDER DEMAND & END PRODUCTS (SIDEBAR PANEL) ── */}
            {linkedSalesOrder && (
              <div className="bg-gradient-to-br from-amber-50/95 via-orange-50/60 to-amber-100/70 dark:from-amber-950/50 dark:via-orange-950/30 dark:to-amber-900/40 border-2 border-amber-300 dark:border-amber-700/80 rounded-2xl p-4 shadow-sm space-y-3">
                <div className="flex items-center justify-between pb-2.5 border-b border-amber-200 dark:border-amber-800">
                  <div className="flex items-center gap-2">
                    <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-amber-500 to-orange-500 text-white flex items-center justify-center shadow-xs">
                      <ShoppingCart className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="font-extrabold text-xs text-amber-950 dark:text-amber-200 uppercase tracking-tight flex items-center gap-1.5">
                        <span>SO Demand End Products</span>
                        <span className="px-1.5 py-0.2 rounded-full text-[10px] bg-amber-200 dark:bg-amber-800 text-amber-900 dark:text-amber-100 font-mono font-black">
                          {linkedSalesOrder.items?.length || 0}
                        </span>
                      </h4>
                      <p className="text-[10px] text-amber-700 dark:text-amber-400 font-semibold truncate max-w-[180px]">
                        SO #{linkedSalesOrder.docNo || linkedSalesOrder.referenceNo || 'SO'} • {linkedSalesOrder.customer?.name || linkedSalesOrder.customerName || 'Customer'}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleAddAllSalesDemandProducts}
                    className="h-6.5 px-2.5 text-[10.5px] font-bold rounded-lg bg-amber-600 hover:bg-amber-700 text-white shadow-3xs cursor-pointer flex items-center gap-1 shrink-0"
                    title="Add all demanded end products into batch queue"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add All</span>
                  </Button>
                </div>

                {/* Items List */}
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {(linkedSalesOrder.items || []).map((it, idx) => {
                    const pId = it.productId || it.product?.id || it.id;
                    const isAdded = selectedProducts.some(p => p.productId === pId);
                    const prodName = it.product?.name || it.productName || it.name || 'End Product';
                    const prodCode = it.product?.code || it.productCode || it.code || 'ITEM';
                    const demandedQty = Number(it.shortfallQty > 0 ? it.shortfallQty : (it.quantity || 100));

                    const matchedMaster = products.find(p => p.id === pId) || it.product || {};
                    const uom = formatCleanUom(
                      (typeof it.product?.unit === 'object' ? (it.product.unit?.abbreviation || it.product.unit?.name) : null) ||
                      it.uomName ||
                      it.product?.unitId ||
                      it.product?.unit ||
                      it.unit ||
                      (typeof matchedMaster.unit === 'object' ? (matchedMaster.unit?.abbreviation || matchedMaster.unit?.name) : null) ||
                      matchedMaster.consumptionUnit ||
                      matchedMaster.uom,
                      'pcs',
                      matchedMaster || it.product || it
                    );
                    const category = resolveCategoryName(matchedMaster) || resolveCategoryName(it.product) || resolveCategoryName(it) || '';
                    const subCategory = resolveSubcategoryName(matchedMaster) || resolveSubcategoryName(it.product) || resolveSubcategoryName(it) || '';
                    const currentStock = Number(matchedMaster.currentStock ?? matchedMaster.stock ?? matchedMaster.availableStock ?? it.product?.currentStock ?? 0);
                    const isSurplus = currentStock >= demandedQty && demandedQty > 0;
                    const shortfallQty = Math.max(0, demandedQty - currentStock);

                    return (
                      <div
                        key={idx}
                        className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 transition-all ${
                          isSurplus
                            ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-400 dark:border-emerald-700 shadow-3xs'
                            : (isAdded
                                ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 shadow-3xs'
                                : 'bg-white dark:bg-slate-900 border-amber-200/90 dark:border-slate-800 shadow-3xs')
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-extrabold text-slate-900 dark:text-white truncate text-[11.5px]" title={prodName}>
                              {prodName}
                            </span>
                            <span className="text-[10px] text-slate-400 font-mono">
                              ({prodCode})
                            </span>
                            {(category || subCategory) && (
                              <span className="px-1.5 py-0.2 rounded text-[8.5px] font-sans font-semibold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                                {[category, subCategory].filter(Boolean).join(' • ')}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 text-[10px] text-slate-500 font-mono mt-0.5 flex-wrap">
                            <span className="font-bold text-amber-700 dark:text-amber-400">
                              Demanded: {demandedQty} {uom}
                            </span>
                            <span>•</span>
                            <span className={currentStock > 0 ? "font-bold text-emerald-700 dark:text-emerald-400" : "text-slate-500"}>
                              Stock: {currentStock} {uom}
                            </span>
                          </div>

                          <div className="mt-1">
                            {isSurplus ? (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/70 dark:text-emerald-200 border border-emerald-300 dark:border-emerald-700">
                                ✓ In Stock ({currentStock} {uom}) • Surplus • No Production Needed
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-amber-100 text-amber-900 dark:bg-amber-950/80 dark:text-amber-300 border border-amber-300 dark:border-amber-700">
                                ⚠️ Shortfall: {shortfallQty} {uom}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-1.5">
                          {isAdded ? (
                            <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1">
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                                <Check className="w-3 h-3" /> In Batch
                              </span>
                              <Button
                                type="button"
                                size="sm"
                                onClick={() => handleRemoveProductFromSalesDemand(pId)}
                                className="h-6 px-1.5 text-[10px] font-bold rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 border border-rose-300 dark:border-rose-700 cursor-pointer shadow-3xs flex items-center gap-0.5"
                                title="Remove this product from batch queue"
                              >
                                <X className="w-3 h-3" />
                                <span>Remove</span>
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => handleAddProductFromSalesDemand(it)}
                              className={`h-6.5 px-2.5 text-[10.5px] font-bold rounded-lg text-white cursor-pointer shadow-3xs flex items-center gap-1 shrink-0 ${
                                isSurplus
                                  ? 'bg-slate-600 hover:bg-slate-700'
                                  : 'bg-indigo-600 hover:bg-indigo-700'
                              }`}
                              title={isSurplus ? "Stock already sufficient — optional add to batch" : "Add this demanded end product to Step 3 batch queue"}
                            >
                              <Plus className="w-3 h-3" />
                              <span>+ Add</span>
                            </Button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Card "Batch summary" */}
            <div className="bg-white dark:bg-slate-900 border border-[#E3E6EC] dark:border-slate-800 rounded-[12px] p-5 shadow-xs space-y-4">
              <div className="pb-3 border-b border-[#E3E6EC] dark:border-slate-800">
                <h3 className="font-bold text-base text-slate-900 dark:text-white">
                  Batch summary
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Live calculation &amp; readiness verification
                </p>
              </div>

              {/* Rows for Base, Template, Est. cost, Stages, Total duration */}
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Base Master</span>
                  <span className="font-bold text-slate-900 dark:text-white break-words text-right max-w-[200px]" title={selectedBaseName}>
                    {selectedBaseName || 'Not Selected'}
                  </span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Template</span>
                  <span className="font-bold text-slate-900 dark:text-white break-words text-right max-w-[200px]" title={selectedTemplate?.name}>
                    {selectedTemplate ? selectedTemplate.name : 'Not Selected'}
                  </span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Est. Cost</span>
                  <span className="font-mono font-black text-sm text-[#4F46E5]">
                    ₹{costingTotals.grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 2 })}
                  </span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Stages</span>
                  <span className="font-bold text-slate-900 dark:text-white">
                    {timelineStages.length} of 14
                  </span>
                </div>

                <div className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Total Duration</span>
                  <span className="font-mono font-bold text-[#0F7B5F]">
                    {totalDurationStr}
                  </span>
                </div>
              </div>

              {/* READINESS Checklist */}
              <div className="pt-2 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black uppercase tracking-wider text-slate-400">
                    READINESS CHECKLIST
                  </span>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    isReadyToStart 
                      ? 'bg-[#0F7B5F]/10 text-[#0F7B5F]' 
                      : 'bg-amber-50 text-[#B45309]'
                  }`}>
                    {isReadyToStart ? 'Ready' : 'Pending Tasks'}
                  </span>
                </div>

                <div className="space-y-2 text-xs">
                  {/* Item 1 */}
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3 h-3 rounded-full shrink-0 ${isPlanTargetSet ? 'bg-[#0F7B5F]' : 'bg-[#CBD5E1]'}`} />
                    <span className={isPlanTargetSet ? 'text-slate-800 dark:text-slate-200 font-medium' : 'text-slate-400'}>
                      Date &amp; shift parameters set
                    </span>
                  </div>

                  {/* Item 2 */}
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3 h-3 rounded-full shrink-0 ${isBaseAndTemplateChosen ? 'bg-[#0F7B5F]' : 'bg-[#CBD5E1]'}`} />
                    <span className={isBaseAndTemplateChosen ? 'text-slate-800 dark:text-slate-200 font-medium' : 'text-slate-400'}>
                      Base &amp; template chosen
                    </span>
                  </div>

                  {/* Item 3 */}
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3 h-3 rounded-full shrink-0 ${areRawMaterialsAllocated ? 'bg-[#0F7B5F]' : 'bg-[#CBD5E1]'}`} />
                    <span className={areRawMaterialsAllocated ? 'text-slate-800 dark:text-slate-200 font-medium' : 'text-slate-400'}>
                      Raw materials allocated ({allocatedRmLines.length} of {requiredRmLines.length})
                    </span>
                  </div>

                  {/* Item 4 */}
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3 h-3 rounded-full shrink-0 ${areStageDurationsSet ? 'bg-[#0F7B5F]' : 'bg-[#CBD5E1]'}`} />
                    <span className={areStageDurationsSet ? 'text-slate-800 dark:text-slate-200 font-medium' : 'text-slate-400'}>
                      Stage durations set (&gt; 0 mins)
                    </span>
                  </div>

                  {/* Item 5: Staff Assigned */}
                  <div className="flex items-center gap-2.5">
                    <span className={`w-3 h-3 rounded-full shrink-0 ${isStaffAssigned ? 'bg-[#0F7B5F]' : 'bg-[#CBD5E1]'}`} />
                    <span className={isStaffAssigned ? 'text-slate-800 dark:text-slate-200 font-medium' : 'text-slate-400'}>
                      Staff assigned ({assignedStaffIds.length} of {labourCount})
                    </span>
                  </div>

                  {/* Shop Floor Execution Flow */}
                  <div className="flex items-center gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                    <span className="w-2 h-2 rounded-full shrink-0 bg-[#0070F2]" />
                    <span>Finished products allocated in <strong>Floor Cockpit</strong></span>
                  </div>
                </div>
              </div>

              {/* Start Standard Production button */}
              <Button
                type="button"
                disabled={saving || !isReadyToStart}
                onClick={() => handleSave('In Progress')}
                className={`w-full h-[44px] rounded-[10px] text-xs font-bold shadow-xs transition-all flex items-center justify-center gap-2 ${
                  isReadyToStart 
                    ? 'bg-[#4F46E5] hover:bg-[#4338CA] text-white cursor-pointer ring-2 ring-indigo-500/20' 
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed opacity-60'
                }`}
              >
                <Play className="w-4 h-4 fill-current" />
                <span>Start Standard Production</span>
              </Button>
            </div>

          </aside>

        </div>

        {/* ── STEP 3: FULL-WIDTH SECTION: RAW MATERIAL FORMULATION & LOT ALLOCATION ── */}
        <div className="w-full space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-[#E3E6EC] dark:border-slate-800 rounded-[12px] p-5 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-[#E3E6EC] dark:border-slate-800 gap-2 mb-4">
              <div className="flex items-center gap-2.5">
                <span className="w-7 h-7 rounded-full bg-[#4F46E5] text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                  3
                </span>
                <div>
                  <h3 className="font-bold text-base text-slate-900 dark:text-white">
                    Raw Material Formulation &amp; Lot Allocation
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Live recipe consumption, alternate UOM selection &amp; mandatory inventory lot reservation
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearchModalMode('RM_MULTI');
                    setSearchModalOpen(true);
                  }}
                  className="h-8 px-3 text-xs font-bold rounded-lg border-amber-400 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40 cursor-pointer shadow-3xs flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>+ Add Raw Materials (Multi-Select)</span>
                </Button>

                <span className={`text-xs font-mono font-bold px-3 py-1 rounded-full ${
                  areRawMaterialsAllocated 
                    ? 'bg-emerald-50 text-[#0F7B5F] border border-emerald-200'
                    : 'bg-amber-50 text-[#B45309] border border-amber-200'
                }`}>
                  {allocatedRmLines.length} of {requiredRmLines.length} Allocated
                </span>
              </div>
            </div>

            {/* Live Recipe Formulation Grid */}
            {selectedTemplate || rawMaterials.length > 0 || selectedProducts.length > 0 ? (
              <BatchAllocationGrid
                rawMaterials={rawMaterials}
                onUpdateRawMaterials={setRawMaterials}
                rawMaterialMasters={rawMaterialMasters}
                onRefreshPrices={handleRefreshPrices}
                refreshingPrices={refreshingPrices}
                plannedOutputQty={totalPlannedQty}
                outputUom={selectedTemplate?.outputUom || selectedBase?.uom || 'Ltr'}
              />
            ) : (
              <div className="p-8 rounded-[12px] border border-dashed border-[#E3E6EC] text-center text-slate-400 space-y-2 bg-slate-50/50">
                <Boxes className="w-8 h-8 mx-auto text-slate-400" />
                <p className="text-sm font-bold text-slate-700 dark:text-slate-300">
                  Select a Production Template in Step 2 to load formulation lines
                </p>
                <p className="text-xs text-slate-500">
                  Live recipe scaling, alternate UOM selection, and mandatory inventory lot reservation will appear here.
                </p>
              </div>
            )}
          </div>
        </div>

        {/* ── STEP 4: FULL-WIDTH SECTION: FACTORY STAGES PALETTE & TIMELINE SEQUENCE (COMBINED!) ── */}
        <div className="w-full">
          <StandardFactoryStagesPalette
            stages={timelineStages}
            onChangeStages={setTimelineStages}
            isEditable={true}
            stepNumber={4}
          />
        </div>

        {/* ── SAP HORIZON SHOPFLOOR FLOW BANNER ── */}
        <div className="w-full bg-gradient-to-r from-blue-50/70 via-indigo-50/40 to-slate-50 dark:from-slate-900 dark:via-indigo-950/20 dark:to-slate-900 border border-blue-200/80 dark:border-blue-800/60 rounded-xl p-4 shadow-xs">
          <div className="flex items-center justify-between flex-wrap gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-[#0070F2] text-white flex items-center justify-center font-black shadow-xs shrink-0">
                <Boxes className="w-5 h-5" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <span>Standard Base Batch Run</span>
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-blue-100 text-[#0070F2] dark:bg-blue-950 dark:text-blue-300">
                    Floor Cockpit Chaining
                  </span>
                </h4>
                <p className="text-[11.5px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Finished products (mould trays, flavour essences, sticks & packaging) are dynamically allocated from the post-evaporation mix in the <strong>Production Floor Cockpit</strong>.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-mono font-bold text-slate-600 dark:text-slate-300 bg-white dark:bg-slate-800/80 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 shadow-3xs">
              <Sparkles className="w-3.5 h-3.5 text-[#0070F2]" />
              <span>Base Mix: <strong className="text-indigo-600 dark:text-indigo-400">{selectedBaseName || 'Active Recipe'}</strong></span>
            </div>
          </div>
        </div>

        {/* ── STEP 5: FULL-WIDTH SECTION: LABOUR & FLOOR STAFF ALLOCATION ── */}
        <div className="w-full">
          <ProductionLabourPicker
            labourCount={labourCount}
            assignedStaffIds={assignedStaffIds}
            labourStaffDetails={labourStaffDetails}
            onChange={({ labourCount: lc, assignedStaffIds: asIds, labourStaffDetails: lsd }) => {
              setLabourCount(lc);
              setAssignedStaffIds(asIds);
              setLabourStaffDetails(lsd);
            }}
            stepNumber={5}
            fullWidth={true}
          />
        </div>

        {/* ── COSTING SUMMARY FOOTER ── */}
        {rawMaterials.length > 0 && (
          <div className="w-full">
            <CostingSummaryFooter
              subTotal={costingTotals.subTotal}
              wastagePct={wastagePct}
              wastageAmt={costingTotals.wastageAmt}
              overheadPct={overheadPct}
              overheadAmt={costingTotals.overheadAmt}
              grandTotal={costingTotals.grandTotal}
              outputQty={totalPlannedQty}
              outputUom={selectedTemplate?.outputUom || selectedBase?.uom || 'Ltr'}
              costPerUnit={costingTotals.costPerUnit}
              isEditable={true}
              onWastagePctChange={setWastagePct}
              onOverheadPctChange={setOverheadPct}
            />
          </div>
        )}

        {/* ── BOTTOM STICKY ACTION BAR & START PRODUCTION ── */}
        <div className="sticky bottom-0 z-30 w-full mt-6 py-4 px-6 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200/80 dark:border-slate-800 rounded-2xl shadow-xl transition-all">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            
            {/* Left: Real-time Batch Summary & Readiness status */}
            <div className="flex items-center gap-3 flex-wrap">
              <div className="flex items-center gap-2">
                <div className={`w-3 h-3 rounded-full ${isReadyToStart ? 'bg-emerald-500 animate-pulse ring-4 ring-emerald-500/20' : 'bg-amber-400'}`} />
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 font-sans">
                  {isReadyToStart ? 'Batch Configuration Ready' : 'Configuration Pending (Steps 1 & 2)'}
                </span>
              </div>

              <div className="hidden md:flex items-center gap-2 text-xs font-mono">
                <span className="text-slate-300 dark:text-slate-700">|</span>
                <span className="text-slate-500 dark:text-slate-400">
                  Date: <strong className="text-slate-800 dark:text-slate-100">{productionDate || '—'}</strong>
                </span>
                <span className="text-slate-300 dark:text-slate-700">•</span>
                <span className="text-slate-500 dark:text-slate-400">
                  Shift: <strong className="text-slate-800 dark:text-slate-100">{shift || '—'}</strong>
                </span>
                {selectedBase && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      Base: <strong className="text-indigo-600 dark:text-indigo-400">{selectedBase.name}</strong>
                    </span>
                  </>
                )}
                {totalPlannedQty > 0 && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      Planned: <strong className="text-emerald-600 dark:text-emerald-400">{totalPlannedQty} {selectedTemplate?.outputUom || selectedBase?.uom || 'Ltr'}</strong>
                    </span>
                  </>
                )}
                {costingTotals?.grandTotal > 0 && (
                  <>
                    <span className="text-slate-300 dark:text-slate-700">•</span>
                    <span className="text-slate-500 dark:text-slate-400">
                      Est. Total: <strong className="text-slate-900 dark:text-white">₹{costingTotals.grandTotal.toLocaleString()}</strong>
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Right: Actions */}
            <div className="flex items-center gap-3 w-full sm:w-auto justify-end">
              <Button
                type="button"
                variant="ghost"
                onClick={() => navigate('/production/standard')}
                className="h-11 px-5 text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-xl cursor-pointer"
              >
                Cancel
              </Button>

              <Button
                type="button"
                variant="outline"
                disabled={saving || loadingBatch}
                onClick={() => handleSave('Draft')}
                className="h-11 px-5 text-xs font-bold border-slate-300 dark:border-slate-700 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer shadow-xs"
              >
                <Save className="w-4 h-4 mr-2 text-slate-500" />
                <span>{isEditMode ? 'Update Draft' : 'Save Draft'}</span>
              </Button>

              <Button
                type="button"
                disabled={saving || loadingBatch || !isReadyToStart}
                onClick={() => handleSave('In Progress')}
                className={`h-11 sm:h-12 px-6 sm:px-8 text-xs sm:text-sm font-black rounded-xl shadow-lg flex items-center justify-center gap-2 transition-all duration-200 ${
                  isReadyToStart && !loadingBatch
                    ? 'bg-gradient-to-r from-indigo-600 via-indigo-700 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white cursor-pointer shadow-indigo-500/25 hover:shadow-indigo-500/40 hover:-translate-y-0.5 active:translate-y-0 ring-2 ring-indigo-400/30'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-400 cursor-not-allowed opacity-60 shadow-none'
                }`}
              >
                {saving ? (
                  <RefreshCw className="w-4 h-4 sm:w-5 sm:h-5 animate-spin" />
                ) : (
                  <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-current" />
                )}
                <span>{isEditMode ? 'Update & Start Production' : 'Start Production'}</span>
              </Button>
            </div>

          </div>
        </div>

        {/* ── PRODUCTION ITEM SEARCH MODAL (FUZZY, SPACE-IGNORING, MULTI-SELECT) ── */}
        {searchModalOpen && (
          <ProductionItemSearchModal
            isOpen={searchModalOpen}
            onClose={() => setSearchModalOpen(false)}
            mode={searchModalMode}
            onSelectProduct={handleSelectProductFromModal}
            onSelectRawMaterials={handleAddSelectedRMs}
          />
        )}

      </main>

    </div>
  );
}
