import React, { useState, useEffect, useMemo, useRef } from 'react';
import { api } from '@/lib/axios';
import { 
  FileText, Search, RefreshCw, AlertTriangle, ShieldAlert, Award, 
  Clock, ArrowRight, X, ChevronLeft, Eye, Printer, Sparkles, Loader2, 
  Download, ShoppingBag, CheckCircle2, User, CreditCard, Banknote, Layers, Plus,
  MessageSquare, Mail, Play, Building2, Send, Share2,
  ArrowUp, ArrowDown, ArrowUpDown, Filter, Save, Camera, ImageIcon, Paperclip,
  Package, Truck, Check, Copy, ExternalLink, Maximize2, Trash2, Calendar, Phone,
  FileCheck, ShieldCheck, MapPin, Edit3, GitFork, History, CheckCheck, Network, Lock, TrendingUp, Factory, Gift
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import Swal from 'sweetalert2';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { jsPDF } from 'jspdf';
import { Pagination } from '@/components/ui/Pagination';
import DashboardBackButton from '@/components/ui/DashboardBackButton';
import useAuthStore from '@/app/store/authStore';
import useCompanyStore from '@/app/store/companyStore';
import { generateA4TaxInvoice, generateThermalReceipt, getSalesDocumentPdfFilename, computeCategoryBifurcation } from '@/utils/salesPdfGenerator';
import { numberToWordsINR, getIndianStates, computeOrderGstSlabs, formatChargeGstLabel, getOrderAncillaryTaxCodes, getTaxRateFromCode } from '@/utils/gstEngine';
import DocumentFlowModal from '@/modules/sales/components/DocumentFlowModal';
import ShipmentTrackingModal from '@/modules/sales/components/ShipmentTrackingModal';
import PaymentStatusEditModal from '@/modules/sales/components/PaymentStatusEditModal';
import ProductPriceHistoryModal from '@/modules/item-setup/components/ProductPriceHistoryModal';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import {
  getActiveSalesListOrders,
  computeSalesTabCounts,
  getCustomerOrderId,
  isSalesOrderConvertedToInvoice,
  hasConversionHistory,
  canDeleteSalesDocument
} from '@/modules/sales/utils/salesListFlowUtils';
import {
  computeSalesOrderTaxBreakdown,
  computeSalesPageTotals,
  formatSalesINR
} from '@/utils/salesListTotals';
import POTimePeriodDropdown from '@/modules/purchase/components/POTimePeriodDropdown';
import {
  SALES_DATE_BASIS_OPTIONS,
  calculateDateRangeBounds,
  isDateWithinBounds,
  getSalesOrderFilterDate,
  formatSalesPeriodDisplay
} from '@/modules/sales/utils/salesDateFilterUtils';
import SearchableSelect from '@/components/ui/SearchableSelect';

// Official WhatsApp SVG Logo Icon
const WhatsAppIcon = ({ className = "w-3.5 h-3.5" }) => (
  <svg viewBox="0 0 24 24" className={`${className} fill-current`} xmlns="http://www.w3.org/2000/svg">
    <path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/>
  </svg>
);

export default function SalesListPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const orderIdParam = searchParams.get('id');
  const user = useAuthStore(s => s.user);
  const isReadOnly = user?.role === 'SUPERVISOR';

  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [searchTerm, setSearchTerm] = useState(() => searchParams.get('search') || '');
  const [copiedPortalId, setCopiedPortalId] = useState(null);
  const [typeFilter, setTypeFilter] = useState(() => {
    const t = searchParams.get('type');
    return t && ['ALL', 'PORTAL', 'Invoice', 'POS', 'Sales Order', 'Sample Order', 'Waiting for Production', 'Quotation'].includes(t) ? t : 'ALL';
  });
  const [paymentStatusFilter, setPaymentStatusFilter] = useState(() => (searchParams.get('paymentStatus') || 'ALL').toUpperCase());

  // Synchronize URL parameters into filters
  useEffect(() => {
    const q = searchParams.get('search');
    if (q !== null && q !== undefined) {
      setSearchTerm(q);
    }
    const t = searchParams.get('type');
    if (t && ['ALL', 'Invoice', 'POS', 'Sales Order', 'Sample Order', 'Waiting for Production', 'Quotation'].includes(t)) {
      setTypeFilter(t);
    }
    const ps = searchParams.get('paymentStatus');
    if (ps) {
      setPaymentStatusFilter(ps.toUpperCase());
    }
  }, [searchParams]);
  const [sortBy, setSortBy] = useState('date_desc');
  const [period, setPeriod] = useState('all');
  const [dateBasis, setDateBasis] = useState('order_date');
  const [customStartDate, setCustomStartDate] = useState('');
  const [customEndDate, setCustomEndDate] = useState('');
  const [appliedCustomStart, setAppliedCustomStart] = useState('');
  const [appliedCustomEnd, setAppliedCustomEnd] = useState('');
  const [selectedOrder, setSelectedOrder] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [convertingOrderId, setConvertingOrderId] = useState(null);
  const [deletingOrderId, setDeletingOrderId] = useState(null);
  const [deletedAuditModalOpen, setDeletedAuditModalOpen] = useState(false);
  const [deletedAuditRecords, setDeletedAuditRecords] = useState([]);
  const [deletedAuditMeta, setDeletedAuditMeta] = useState({ total: 0, auditFilePath: '' });
  const [loadingDeletedAudit, setLoadingDeletedAudit] = useState(false);
  const [deletedAuditFilter, setDeletedAuditFilter] = useState('ALL');
  const [deletedAuditSearch, setDeletedAuditSearch] = useState('');
  
  // Document Flow & Grouping State
  const [flowModalState, setFlowModalState] = useState({ isOpen: false, orderId: null, docNo: '', order: null });
  const [groupByChain, setGroupByChain] = useState(true); // Default enabled
  const [showTaxCols, setShowTaxCols] = useState(false); // Optional Without GST & GST Amount columns toggle
  const openDocumentFlowModal = (order) => setFlowModalState({ isOpen: true, orderId: order?.id, docNo: order?.docNo || order?.referenceNo, order });
  const [trackingModalOrder, setTrackingModalOrder] = useState(null);
  const [paymentEditOrder, setPaymentEditOrder] = useState(null);
  const handleTrackingSaved = (orderId, savedTracking, _portalUpdated, syncedLogistics) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              shipmentTracking: savedTracking,
              transporterName: syncedLogistics?.transporterName || savedTracking?.courierCompany || o.transporterName,
              lrNo: syncedLogistics?.lrNo || savedTracking?.awbNumber || o.lrNo,
              shippingMethod: syncedLogistics?.shippingMethod || o.shippingMethod,
              vehicleNo: syncedLogistics?.vehicleNo !== undefined ? syncedLogistics.vehicleNo : o.vehicleNo,
              ewayBillNo: syncedLogistics?.ewayBillNo !== undefined ? syncedLogistics.ewayBillNo : o.ewayBillNo,
              deliveryDate: syncedLogistics?.expectedDeliveryDate || o.deliveryDate
            }
          : o
      )
    );
  };
  const handlePaymentEditSaved = (orderId, updatedData) => {
    setOrders((prev) =>
      prev.map((o) =>
        o.id === orderId
          ? {
              ...o,
              paymentStatus: updatedData?.paymentStatus || o.paymentStatus,
              paymentMode: updatedData?.paymentMode || o.paymentMode,
              paymentTerms: updatedData?.paymentTerms || o.paymentTerms,
              amountPaid: updatedData?.amountPaid !== undefined ? Number(updatedData.amountPaid) : o.amountPaid
            }
          : o
      )
    );
  };
  
  // Dynamic settings & Tab view
  const [companySettings, setCompanySettings] = useState(null);
  const [layoutMode, setLayoutMode] = useState('A4'); // A4 or POS
  const [priceMode, setPriceMode] = useState('WITH_RATE'); // 'WITH_RATE' | 'WITHOUT_RATE'
  const [categoryMode, setCategoryMode] = useState('WITH_CATEGORY'); // 'WITH_CATEGORY' | 'WITHOUT_CATEGORY'
  const [contentsSummaryType, setContentsSummaryType] = useState('CATEGORY'); // 'NONE' | 'CATEGORY'
  const [activePdfUrl, setActivePdfUrl] = useState(null);
  const [activeStudioTab, setActiveStudioTab] = useState('contents'); // 'contents' | 'batch-cost' | 'logistics' | 'accounting' | 'tax' | 'attachments' | 'pdf'
  const [batchCostAudit, setBatchCostAudit] = useState(null);
  const [loadingCostAudit, setLoadingCostAudit] = useState(false);
  const [priceHistoryModalProduct, setPriceHistoryModalProduct] = useState(null);

  // Photo modal & Attachment upload state
  const [previewPhotoUrl, setPreviewPhotoUrl] = useState(null);
  const [isUploadingAttachment, setIsUploadingAttachment] = useState(false);
  const [attachments, setAttachments] = useState([]);
  const cameraInputRef = useRef(null);
  const galleryInputRef = useRef(null);

  // Editing State for Detailed Inspector View
  const [isEditing, setIsEditing] = useState(false);

  // Custom Terms & Conditions and Payment Details
  const [orderTerms, setOrderTerms] = useState('');
  const [paymentDetails, setPaymentDetails] = useState({
    bankName: '',
    accountNo: '',
    ifsc: '',
    branch: '',
    transactionRef: '',
    upiId: '',
    mobileNo: '',
    utrRef: '',
    cashReceived: 0,
    cashierNote: '',
    cardLast4: '',
    cardNetwork: 'Visa',
    terminalCode: ''
  });

  // Editable Form fields for the Detailed View
  const [editForm, setEditForm] = useState({
    shipToAddress: '',
    billToAddress: '',
    shippingMethod: 'Road Transport',
    transporterName: '',
    vehicleNo: '',
    lrNo: '',
    ewayBillNo: '',
    ewayBillDate: '',
    paymentTerms: 'Not Paid',
    paymentStatus: 'PAID',
    paymentMethod: 'Bank Transfer / NEFT',
    amountPaid: 0,
    placeOfSupply: '33',
    taxRegNo: '',
    internalNote: '',
    remarks: '',
    salesEmployee: '-No Sales Employee-',
    owner: 'Mathan'
  });

  const resetEditForm = (order) => {
    if (!order) return;
    setEditForm({
      shipToAddress: order.deliveryAddress || '',
      billToAddress: order.billToAddress || order.customer?.billingAddress || order.deliveryAddress || '',
      shippingMethod: order.shippingMethod || 'Road Transport',
      transporterName: order.transporterName || '',
      vehicleNo: order.vehicleNo || '',
      lrNo: order.lrNo || '',
      ewayBillNo: order.ewayBillNo || '',
      ewayBillDate: order.ewayBillDate ? order.ewayBillDate.split('T')[0] : '',
      paymentTerms: order.paymentTerms || (order.type === 'POS' ? 'Immediate Cash' : 'Not Paid'),
      paymentStatus: order.paymentStatus || (order.type === 'POS' ? 'PAID' : 'PENDING'),
      paymentMethod: order.paymentMode || (order.type === 'POS' ? 'Cash' : 'Bank Transfer / NEFT'),
      amountPaid: Number(order.amountPaid || (order.type === 'POS' ? order.grandTotal : 0)),
      placeOfSupply: order.placeOfSupply || '33',
      taxRegNo: order.taxRegNo || order.customer?.gstin || '',
      internalNote: order.internalNote || '',
      remarks: order.quotationNote || '',
      salesEmployee: order.salesEmployee || '-No Sales Employee-',
      owner: order.creator?.name || order.cashierName || 'Mathan'
    });

    const pDet = order.paymentDetails || {};
    setPaymentDetails({
      bankName: pDet.bankName || '',
      accountNo: pDet.accountNo || pDet.bankAccountNo || '',
      ifsc: pDet.ifsc || pDet.bankIfsc || '',
      branch: pDet.branch || pDet.bankBranch || '',
      transactionRef: pDet.transactionRef || '',
      upiId: pDet.upiId || '',
      mobileNo: pDet.mobileNo || pDet.upiPhone || '',
      utrRef: pDet.utrRef || '',
      cashReceived: pDet.cashReceived !== undefined ? pDet.cashReceived : Number(order.amountPaid || 0),
      cashierNote: pDet.cashierNote || '',
      cardLast4: pDet.cardLast4 || '',
      cardNetwork: pDet.cardNetwork || 'Visa',
      terminalCode: pDet.terminalCode || ''
    });

    setOrderTerms(order.termsAndConditions || order.quotationNote || '');
  };

  // Pagination State - defaults to 'ALL' to display fully without overflow
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState('ALL');

  // Live Company & Tax Settings from store
  const storeCompany = useCompanyStore((s) => s.company);
  const fetchCompany = useCompanyStore((s) => s.fetchCompany);
  const compName = storeCompany?.companyName || 'Company';
  const compAddr = storeCompany?.companyAddress || 'Factory / Registered Office Address';
  const compGstin = storeCompany?.companyGstin || '';

  const fetchSales = async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setFetchError(null);
    }
    try {
      const res = await api.get('/orders');
      const list = Array.isArray(res.data) ? res.data : (Array.isArray(res.data?.data) ? res.data.data : []);
      setOrders(list.filter(o => o.type === 'Invoice' || o.type === 'Sales Order' || o.type === 'POS' || o.type === 'Quotation' || o.type === 'Sample Order' || o.orderMode === 'SAMPLE' || Boolean(o.isSample)));
      setFetchError(null);
    } catch (e) {
      console.error('Failed to fetch sales orders', e);
      if (!silent) {
        const msg = e?.response?.data?.message || e?.response?.data?.error || e?.message || 'Unable to load sales records from server.';
        setFetchError(msg);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  // Automatic live sync every 10 seconds
  useEffect(() => {
    fetchSales();
    const interval = setInterval(() => {
      fetchSales(true);
    }, 10000);

    api.get('/setup/tax').then(res => {
      if (res.data) setCompanySettings(res.data);
    }).catch(err => console.warn('Could not load setup tax', err));

    return () => clearInterval(interval);
  }, []);

  // Fetch full details when an order ID is selected in the URL
  useEffect(() => {
    const fetchOrderDetail = async () => {
      if (!orderIdParam) {
        setSelectedOrder(null);
        return;
      }
      setLoadingDetail(true);
      try {
        const res = await api.get(`/orders/${orderIdParam}`);
        setSelectedOrder(res.data);
      } catch (err) {
        console.error('Failed to load order details', err);
      } finally {
        setLoadingDetail(false);
      }
    };
    fetchOrderDetail();
  }, [orderIdParam]);

  // Fetch batch cost audit when order is selected
  useEffect(() => {
    if (!orderIdParam) {
      setBatchCostAudit(null);
      return;
    }
    const fetchCostAudit = async () => {
      setLoadingCostAudit(true);
      try {
        const res = await api.get(`/orders/${orderIdParam}/batch-cost-audit`);
        setBatchCostAudit(res.data);
      } catch (err) {
        console.warn('Could not load batch cost audit', err);
        setBatchCostAudit(null);
      } finally {
        setLoadingCostAudit(false);
      }
    };
    fetchCostAudit();
  }, [orderIdParam]);

  // Sync edit form and attachments whenever selectedOrder changes
  useEffect(() => {
    if (selectedOrder) {
      resetEditForm(selectedOrder);
      setIsEditing(false);
      if ((selectedOrder.type === 'Sample Order' || selectedOrder.orderMode === 'SAMPLE' || Boolean(selectedOrder.isSample)) && (activeStudioTab === 'accounting' || activeStudioTab === 'tax')) {
        setActiveStudioTab('contents');
      }

      // Parse attachments
      let initialAttachments = [];
      if (selectedOrder.attachmentUrl) {
        initialAttachments.push({
          id: 'att_primary',
          url: selectedOrder.attachmentUrl,
          filename: selectedOrder.attachmentUrl.split('/').pop() || 'Invoice_Doc.png',
          uploadedAt: new Date(selectedOrder.createdAt).toLocaleDateString('en-GB'),
          fileSize: '520 KB',
          orderId: selectedOrder.docNo || selectedOrder.referenceNo
        });
      }
      if (selectedOrder.internalNote && selectedOrder.internalNote.includes('[[ATTACHMENT:')) {
        try {
          const match = selectedOrder.internalNote.match(/\[\[ATTACHMENT:(.*?)\]\]/);
          if (match && match[1]) {
            const parsed = JSON.parse(match[1]);
            if (Array.isArray(parsed)) {
              initialAttachments = [...initialAttachments, ...parsed];
            }
          }
        } catch (e) {
          // ignore parse error
        }
      }
      setAttachments(initialAttachments);
    }
  }, [selectedOrder]);

  // Handle PDF Generation
  useEffect(() => {
    if (selectedOrder) {
      if (selectedOrder.type === 'POS' && layoutMode !== 'POS') {
        setLayoutMode('POS');
      } else if (selectedOrder.type !== 'POS' && layoutMode === 'POS') {
        setLayoutMode('A4');
      }
    }
  }, [selectedOrder?.id]);

  useEffect(() => {
    if (selectedOrder) {
      const activeSettings = companySettings || storeCompany;
      const pdfOptions = {
        showRates: priceMode === 'WITH_RATE',
        withoutRate: priceMode === 'WITHOUT_RATE',
        withCategoryWise: categoryMode === 'WITH_CATEGORY'
      };
      let blob;
      try {
        blob = layoutMode === 'A4'
          ? generateA4TaxInvoice(selectedOrder, activeSettings, pdfOptions)
          : generateThermalReceipt(selectedOrder, activeSettings, pdfOptions);
      } catch (err) {
        console.warn('Advanced PDF generator error, falling back to legacy compiler:', err);
        try {
          blob = layoutMode === 'A4' 
            ? compileInvoiceA4PDF(selectedOrder, activeSettings, pdfOptions) 
            : compileThermalBillPDF(selectedOrder, activeSettings, pdfOptions);
        } catch (fallbackErr) {
          console.error('All PDF compilers failed:', fallbackErr);
        }
      }
      
      if (activePdfUrl) {
        URL.revokeObjectURL(activePdfUrl);
      }
      if (blob) {
        const url = URL.createObjectURL(blob);
        setActivePdfUrl(url);
      }
    }
  }, [selectedOrder, layoutMode, priceMode, categoryMode, companySettings]);

  // Reset page when search or filter state changes
  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, typeFilter, paymentStatusFilter, sortBy, period, appliedCustomStart, appliedCustomEnd, dateBasis]);

  const dateRange = useMemo(
    () => calculateDateRangeBounds(period, appliedCustomStart, appliedCustomEnd),
    [period, appliedCustomStart, appliedCustomEnd]
  );

  const periodDisplayText = useMemo(
    () => formatSalesPeriodDisplay(period, dateRange, dateBasis),
    [period, dateRange, dateBasis]
  );

  const handleApplyCustomRange = (e) => {
    if (e?.preventDefault) e.preventDefault();
    setAppliedCustomStart(customStartDate);
    setAppliedCustomEnd(customEndDate);
    setPeriod('custom');
    setCurrentPage(1);
  };

  const handleClearCustomRange = () => {
    setCustomStartDate('');
    setCustomEndDate('');
    setAppliedCustomStart('');
    setAppliedCustomEnd('');
  };

  // Only show the latest active stage in each lifecycle chain so converted Quotations
  // live under their Sales Order History, and invoiced Sales Orders live under Tax Invoice History.
  const activeOrders = useMemo(() => getActiveSalesListOrders(orders), [orders]);

  // Tab counts for clean commercial transaction models
  const tabCounts = useMemo(() => computeSalesTabCounts(activeOrders), [activeOrders]);

  // Filtered orders list based on selected commercial tab
  const filteredOrders = useMemo(() => {
    return activeOrders.filter(order => {
      if (typeFilter === 'POS') {
        if (order.type !== 'POS') return false;
      } else if (typeFilter === 'Invoice') {
        if (order.type !== 'Invoice') return false;
      } else if (typeFilter === 'Sales Order') {
        if (order.type !== 'Sales Order') return false;
      } else if (typeFilter === 'Sample Order') {
        if (order.type !== 'Sample Order' && order.orderMode !== 'SAMPLE' && !order.isSample) return false;
      } else if (typeFilter === 'Waiting for Production') {
        if (order.status !== 'Waiting for Production' && order.orderMode !== 'NEED_PLANNING') return false;
      } else if (typeFilter === 'Quotation') {
        if (order.type !== 'Quotation') return false;
      } else if (typeFilter === 'PORTAL') {
        if (order.portalOrderSource ? order.portalOrderSource !== 'PORTAL' : !getCustomerOrderId(order)) return false;
      } else if (typeFilter !== 'ALL') {
        if (order.type !== typeFilter) return false;
      }

      if (paymentStatusFilter !== 'ALL' && (order.paymentStatus || 'PAID') !== paymentStatusFilter) return false;
      if (!isDateWithinBounds(getSalesOrderFilterDate(order, dateBasis), period, dateRange)) return false;
      if (!searchTerm.trim()) return true;
      const chainFields = Array.isArray(order.documentChain)
        ? order.documentChain.flatMap((d) => [d.docNo, d.referenceNo])
        : [];
      const portalOrderIdStr = getCustomerOrderId(order);
      return fuzzyMatch([
        order.referenceNo,
        order.docNo,
        portalOrderIdStr,
        order.portalOrderNumber,
        order.portalOrder?.orderNumber,
        order.customerRefNo,
        order.shipmentTracking?.courierCompany,
        order.shipmentTracking?.awbNumber,
        order.shipmentTracking?.consignmentId,
        order.customer?.name || order.customerName,
        order.customer?.phone || order.customerPhone,
        order.customer?.gstin || order.taxRegNo,
        order.counterId,
        order.cashierName,
        order.status,
        order.paymentStatus,
        order.paymentTerms,
        order.type,
        order.grandTotal != null ? String(order.grandTotal) : '',
        order.totalSubtotal != null ? String(order.totalSubtotal) : '',
        ...chainFields,
      ], searchTerm);
    }).sort((a, b) => {
      if (sortBy === 'date_desc') return new Date(b.createdAt) - new Date(a.createdAt);
      if (sortBy === 'date_asc') return new Date(a.createdAt) - new Date(b.createdAt);
      if (sortBy === 'doc_asc') return (a.docNo || a.referenceNo || '').localeCompare(b.docNo || b.referenceNo || '', undefined, { numeric: true });
      if (sortBy === 'doc_desc') return (b.docNo || b.referenceNo || '').localeCompare(a.docNo || a.referenceNo || '', undefined, { numeric: true });
      if (sortBy === 'portal_asc' || sortBy === 'portal_desc') {
        const pa = getCustomerOrderId(a);
        const pb = getCustomerOrderId(b);
        if (Boolean(pa) !== Boolean(pb)) return pa ? -1 : 1;
        const cmp = pa.localeCompare(pb, undefined, { numeric: true });
        return sortBy === 'portal_asc' ? cmp : -cmp;
      }
      if (sortBy === 'party_asc') return (a.customerName || a.customer?.name || '').localeCompare(b.customerName || b.customer?.name || '');
      if (sortBy === 'party_desc') return (b.customerName || b.customer?.name || '').localeCompare(a.customerName || a.customer?.name || '');
      if (sortBy === 'amount_desc') return Number(b.grandTotal || b.totalSubtotal || 0) - Number(a.grandTotal || a.totalSubtotal || 0);
      if (sortBy === 'amount_asc') return Number(a.grandTotal || a.totalSubtotal || 0) - Number(b.grandTotal || b.totalSubtotal || 0);
      if (sortBy === 'payment_asc') return (a.paymentStatus || '').localeCompare(b.paymentStatus || '');
      return 0;
    });
  }, [activeOrders, typeFilter, paymentStatusFilter, searchTerm, sortBy, period, dateRange, dateBasis]);

  // Grouped chains by shared rootOrderId
  const groupedChains = useMemo(() => {
    if (!groupByChain) return [];
    const groupsMap = new Map();
    filteredOrders.forEach(order => {
      const groupKey = order.rootOrderId || order.id;
      if (!groupsMap.has(groupKey)) {
        groupsMap.set(groupKey, {
          rootOrderId: groupKey,
          chainSummary: order.chainSummary || order.docNo || order.referenceNo,
          customerName: order.customerName || order.customer?.name,
          customerType: order.customer?.customerType || 'B2B',
          orders: [],
          totalAmount: 0,
          latestDate: order.createdAt
        });
      }
      const grp = groupsMap.get(groupKey);
      grp.orders.push(order);
      if (new Date(order.createdAt) > new Date(grp.latestDate)) {
        grp.latestDate = order.createdAt;
      }
    });

    // Sort documents within each group chronologically (Quotation -> Order -> Invoice)
    return Array.from(groupsMap.values()).map(grp => {
      grp.orders.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
      const latestDoc = grp.orders[grp.orders.length - 1];
      grp.totalAmount = Number(latestDoc.grandTotal || latestDoc.totalSubtotal || 0);
      grp.latestStatus = latestDoc.status;
      return grp;
    });
  }, [filteredOrders, groupByChain]);

  const handleToggleSort = (field) => {
    setSortBy(prev => {
      if (field === 'date') return prev === 'date_desc' ? 'date_asc' : 'date_desc';
      if (field === 'doc') return prev === 'doc_asc' ? 'doc_desc' : 'doc_asc';
      if (field === 'portal') return prev === 'portal_desc' ? 'portal_asc' : 'portal_desc';
      if (field === 'party') return prev === 'party_asc' ? 'party_desc' : 'party_asc';
      if (field === 'amount') return prev === 'amount_desc' ? 'amount_asc' : 'amount_desc';
      if (field === 'payment') return prev === 'payment_asc' ? 'date_desc' : 'payment_asc';
      return 'date_desc';
    });
  };

  const handleCopyPortalOrderId = async (e, code, orderKey) => {
    e.stopPropagation();
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      // ignore clipboard restrictions on non-HTTPS contexts
    }
    setCopiedPortalId(orderKey);
    setTimeout(() => {
      setCopiedPortalId((prev) => (prev === orderKey ? null : prev));
    }, 1800);
  };

  const getSortIcon = (field) => {
    if (sortBy === `${field}_asc`) return <ArrowUp className="w-3.5 h-3.5 text-indigo-600 inline ml-1" />;
    if (sortBy === `${field}_desc`) return <ArrowDown className="w-3.5 h-3.5 text-indigo-600 inline ml-1" />;
    return <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 opacity-60 inline ml-1" />;
  };

  // Legacy PDF compilers (fallback - wraps advanced salesPdfGenerator)
  const compileInvoiceA4PDF = (order, settings, options = {}) => {
    return generateA4TaxInvoice(order, settings, options);
  };

  const compileThermalBillPDF = (order, settings, options = {}) => {
    return generateThermalReceipt(order, settings, options);
  };

  const handleDownloadActivePdf = async () => {
    if (!selectedOrder) return;
    let activeSettings = companySettings || storeCompany;
    try {
      const taxRes = await api.get('/setup/tax');
      if (taxRes.data) {
        activeSettings = taxRes.data;
        setCompanySettings(taxRes.data);
        useCompanyStore.getState().setCompany(taxRes.data);
      }
    } catch (e) {}

    const pdfOptions = {
      showRates: priceMode === 'WITH_RATE',
      withoutRate: priceMode === 'WITHOUT_RATE',
      withCategoryWise: categoryMode === 'WITH_CATEGORY'
    };
    let blob;
    try {
      blob = layoutMode === 'A4'
        ? generateA4TaxInvoice(selectedOrder, activeSettings, pdfOptions)
        : generateThermalReceipt(selectedOrder, activeSettings, pdfOptions);
    } catch (err) {
      try {
        blob = layoutMode === 'A4' 
          ? compileInvoiceA4PDF(selectedOrder, activeSettings, pdfOptions) 
          : compileThermalBillPDF(selectedOrder, activeSettings, pdfOptions);
      } catch (fallbackErr) {
        console.error('All PDF download compilers failed:', fallbackErr);
      }
    }
    if (!blob) {
      Swal.fire({
        icon: 'error',
        title: 'PDF Generation Failed',
        text: 'An error occurred while compiling the document PDF.',
        confirmButtonColor: '#4f46e5'
      });
      return;
    }
    const downloadUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = downloadUrl;
    a.download = getSalesDocumentPdfFilename(selectedOrder, layoutMode, pdfOptions);
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(downloadUrl), 60000);
  };

  const handlePrintActivePdf = () => {
    const iframe = document.getElementById('sales-detail-pdf-frame');
    if (iframe) {
      iframe.contentWindow.focus();
      iframe.contentWindow.print();
    }
  };

  // WhatsApp 1-Click Direct Web Dispatch (with Automatic Bill PDF Generation, Download & Link)
  const handleShareWhatsApp = async (order) => {
    const rawPhone = order.customerPhone || order.customer?.phone;
    if (!rawPhone) {
      Swal.fire({
        icon: 'warning',
        title: 'Missing Phone Number',
        text: 'This customer has no phone number recorded.',
        confirmButtonColor: '#4f46e5'
      });
      return;
    }
    
    let cleanPhone = rawPhone.replace(/[^0-9]/g, '');
    if (cleanPhone.length === 10) cleanPhone = '91' + cleanPhone;

    const docNo = order.docNo || order.referenceNo || 'SO0001262711';
    const grandTotal = Number(order.grandTotal || order.totalSubtotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 });
    const dateStr = new Date(order.createdAt).toLocaleDateString('en-GB');
    const custName = order.customerName || order.customer?.name || 'Valued Client';
    const activeSettings = companySettings || storeCompany;
    const company = activeSettings?.companyName || 'LEONEX';

    // 1. Fetch full order if items are missing or empty
    let fullOrder = order;
    if (!order.items || order.items.length === 0) {
      try {
        const res = await api.get(`/orders/${order.id}`);
        if (res.data) fullOrder = { ...order, ...res.data };
      } catch (e) {
        console.warn('Could not fetch full order details, using summary:', e);
      }
    }

    // 2. Generate and download statutory Bill PDF directly to device
    const pdfFilename = getSalesDocumentPdfFilename(fullOrder, layoutMode);
    
    try {
      let pdfBlob;
      try {
        pdfBlob = (fullOrder.type === 'POS' && layoutMode === 'POS')
          ? generateThermalReceipt(fullOrder, activeSettings)
          : generateA4TaxInvoice(fullOrder, activeSettings);
      } catch (pdfErr) {
        console.warn('Advanced PDF generator error, falling back:', pdfErr);
        pdfBlob = generateA4TaxInvoice(fullOrder, activeSettings);
      }

      if (pdfBlob) {
        const downloadUrl = URL.createObjectURL(pdfBlob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = pdfFilename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(downloadUrl), 10000);
      }
    } catch (err) {
      console.error('Failed to trigger bill PDF download:', err);
    }

    const fmtWaINR = (val) => Number(val || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const customerOrderId = getCustomerOrderId(fullOrder) || getCustomerOrderId(order) || fullOrder.customerOrderNo || fullOrder.customerOrderNumber || '';
    const isSampleWa = fullOrder.type === 'Sample Order' || fullOrder.orderMode === 'SAMPLE' || Boolean(fullOrder.isSample);
    const printableLines = (fullOrder.items || []).filter(i => !i.isPackingCharge && !i.is_packing_charge);
    const itemLines = printableLines.slice(0, 8).map((it, idx) => {
      const isRM = Boolean(it.rawMaterialId || it.itemType === 'RAW_MATERIAL');
      const tag = isRM ? '[RM]' : '[FG]';
      const name = it.productName || it.product?.name || it.itemDescription || (isRM ? it.rawMaterial?.name : 'Item');
      const qty = Number(it.quantity || 1);
      const uom = it.uomName || (isRM ? 'kg' : (it.product?.unitOfSale || 'pcs'));
      if (isSampleWa) {
        return `${idx + 1}. *${tag} ${name}*\n   Qty: ${qty} ${uom} _(Free Sample)_`;
      }
      const rate = Number(it.unitPrice || 0);
      const lineSub = Number(it.subtotal || (qty * rate));
      return `${idx + 1}. *${tag} ${name}*\n   ${qty} ${uom} × ₹${fmtWaINR(rate)} = *₹${fmtWaINR(lineSub)}*`;
    }).join('\n');

    const extraItemsCount = printableLines.length - 8;
    const extraItemsText = extraItemsCount > 0 ? `\n   _...and ${extraItemsCount} more item(s) in the attached PDF_` : '';
    const waSampleTotalQty = printableLines.reduce((s, it) => s + Number(it.quantity || 0), 0);
    const rawGrandTotal = Number(fullOrder.grandTotal || fullOrder.totalSubtotal || 0);
    const amountInWords = numberToWordsINR(rawGrandTotal);

    // Dynamic Product & Charges calculation for WhatsApp
    const waProductLines = (fullOrder.items || []).filter(i => !i.isPackingCharge && !i.is_packing_charge);
    const waProductAmt = waProductLines.reduce((s, it) => s + Number(it.subtotal || (Number(it.quantity || 1) * Number(it.unitPrice || 0))), 0);
    const waDisc = Number(fullOrder.discountValue || fullOrder.invoiceDiscount || 0);
    const waFreight = Number(fullOrder.freight || 0);
    const waPacking = Number(fullOrder.packingCharges || 0);
    const waLoading = Number(fullOrder.loadingCharges || 0);
    const waOther = Number(fullOrder.otherCharges || 0);

    const waActiveCharges = [];
    if (waPacking > 0) waActiveCharges.push('Packing');
    if (waLoading > 0) waActiveCharges.push('Loading');
    if (waFreight > 0) waActiveCharges.push('Freight');
    if (waOther > 0) waActiveCharges.push('Other Charges');

    let waProductAndChargesLabel = 'Total Product Amount';
    if (waActiveCharges.length === 1) {
      waProductAndChargesLabel = `Total Product & ${waActiveCharges[0]} Amount`;
    } else if (waActiveCharges.length === 2) {
      waProductAndChargesLabel = `Total Product, ${waActiveCharges[0]} & ${waActiveCharges[1]}`;
    } else if (waActiveCharges.length > 2) {
      waProductAndChargesLabel = 'Total Product & Charges Amount';
    }

    const waTotalProductAndCharges = Math.max(0, waProductAmt - waDisc) + waFreight + waPacking + waLoading + waOther;

    const docTypeLabel = isSampleWa ? 'SAMPLE ORDER (FREE SAMPLE)' : (fullOrder.type ? fullOrder.type.toUpperCase() : 'TAX INVOICE');
    const waIsInterState = String(fullOrder.placeOfSupply || '33') !== '33';
    const waAncCodes = getOrderAncillaryTaxCodes(fullOrder);
    const waFreightRate = getTaxRateFromCode(fullOrder.freightTaxCode || waAncCodes.freightTaxCode, Number(fullOrder.freightRate !== undefined ? fullOrder.freightRate : (fullOrder.freightGst !== false ? 18 : 0)));
    const waPackingItemRate = fullOrder.items?.find(it => it.isPackingCharge || it.is_packing_charge)?.gstRate;
    const waPackingRate = getTaxRateFromCode(fullOrder.packingTaxCode || waAncCodes.packingTaxCode, Number(fullOrder.packingChargesRate || fullOrder.packingRate || waPackingItemRate || 5));
    const waLoadingRate = getTaxRateFromCode(fullOrder.loadingTaxCode || waAncCodes.loadingTaxCode, Number(fullOrder.loadingChargesRate || fullOrder.loadingRate || 0));
    const waOtherRate = getTaxRateFromCode(fullOrder.otherTaxCode || waAncCodes.otherTaxCode, Number(fullOrder.otherChargesRate || fullOrder.otherRate || 0));

    const getWaRateText = (rate) => {
      if (rate <= 0) return 'Exempt 0%';
      if (waIsInterState) return `${rate}% IGST`;
      const half = Math.round((rate / 2) * 100) / 100;
      return `CGST ${half}% + SGST ${half}%`;
    };

    const waSlabs = computeOrderGstSlabs(fullOrder, waIsInterState);
    let waTaxLines = '';
    if (waSlabs && waSlabs.length > 0) {
      if (!waIsInterState) {
        waTaxLines = waSlabs.map(s => 
          `• CGST ${s.halfRate}%: ₹${fmtWaINR(s.cgstAmount)}\n• SGST ${s.halfRate}%: ₹${fmtWaINR(s.sgstAmount)}`
        ).join('\n');
      } else {
        waTaxLines = waSlabs.map(s => 
          `• IGST ${s.rate}%: ₹${fmtWaINR(s.igstAmount)}`
        ).join('\n');
      }
      const totalTaxSum = waSlabs.reduce((sum, s) => sum + s.totalTax, 0);
      waTaxLines += `\n• Total GST Tax: ₹${fmtWaINR(totalTaxSum)}`;
    } else {
      const totalTax = Number(fullOrder.cgst || 0) + Number(fullOrder.sgst || 0) + Number(fullOrder.igst || 0);
      if (!waIsInterState) {
        if (Number(fullOrder.cgst || 0) > 0) waTaxLines += `• CGST Tax: ₹${fmtWaINR(fullOrder.cgst)}\n`;
        if (Number(fullOrder.sgst || 0) > 0) waTaxLines += `• SGST Tax: ₹${fmtWaINR(fullOrder.sgst)}\n`;
      } else {
        if (Number(fullOrder.igst || 0) > 0) waTaxLines += `• IGST Tax: ₹${fmtWaINR(fullOrder.igst)}\n`;
      }
      if (totalTax > 0) waTaxLines += `• Total GST Tax: ₹${fmtWaINR(totalTax)}`;
    }

    const customerIdLine = customerOrderId ? `▪ *Customer Order ID:* ${customerOrderId}\n` : '';
    const supplyLabel = fullOrder.placeOfSupply ? fullOrder.placeOfSupply : 'Intra-State';
    const supportPhone = activeSettings?.companyMobile || '+91 99404 54154';
    const payStatusLabel = String(fullOrder.paymentStatus || 'PENDING').toUpperCase();

    const text = isSampleWa
      ? `*${docTypeLabel}*
*${company}*
━━━━━━━━━━━━━━━━━━━━━━
${customerIdLine}▪ *Date:* ${dateStr}
▪ *Party:* ${custName}
▪ *Phone:* ${rawPhone}
▪ *Supply:* ${supplyLabel}
━━━━━━━━━━━━━━━━━━━━━━
*SAMPLE ITEMS DISPATCHED*
${itemLines || '1 Line Item'}${extraItemsText}
━━━━━━━━━━━━━━━━━━━━━━
• *Total Sample Qty:* ${waSampleTotalQty} unit(s)
• *Chargeable Value:* Free Sample (No Charge)
━━━━━━━━━━━━━━━━━━━━━━
_Official PDF document is attached herewith._
Thank you for choosing *${company}*!
Support: ${supportPhone}`
      : `*${docTypeLabel}*
*${company}*
━━━━━━━━━━━━━━━━━━━━━━
${customerIdLine}▪ *Date:* ${dateStr}
▪ *Party:* ${custName}
▪ *Phone:* ${rawPhone}
▪ *GSTIN:* ${fullOrder.customer?.gstin || fullOrder.taxRegNo || 'URP'}
▪ *Supply:* ${supplyLabel}
━━━━━━━━━━━━━━━━━━━━━━
*ITEMIZED SUMMARY*
${itemLines || '1 Line Item'}${extraItemsText}
━━━━━━━━━━━━━━━━━━━━━━
*BILL BREAKDOWN*
• Product Amount: ₹${fmtWaINR(waProductAmt)}
${waDisc > 0 ? `• Discount: -₹${fmtWaINR(waDisc)}\n` : ''}${waFreight > 0 ? `• Freight & Logistics (${getWaRateText(waFreightRate)}): ₹${fmtWaINR(waFreight)}\n` : ''}${waPacking > 0 ? `• Package Charges (${getWaRateText(waPackingRate)}): ₹${fmtWaINR(waPacking)}\n` : ''}${waLoading > 0 ? `• Loading Charges (${getWaRateText(waLoadingRate)}): ₹${fmtWaINR(waLoading)}\n` : ''}${waOther > 0 ? `• Other Charges (${getWaRateText(waOtherRate)}): ₹${fmtWaINR(waOther)}\n` : ''}• *${waProductAndChargesLabel}:* ₹${fmtWaINR(waTotalProductAndCharges)}
${waTaxLines ? `${waTaxLines}\n` : ''}• Round-Off: ${Number(fullOrder.roundOff || 0) < 0 ? `-₹${Math.abs(Number(fullOrder.roundOff)).toFixed(2)}` : `+₹${Number(fullOrder.roundOff || 0).toFixed(2)}`}
━━━━━━━━━━━━━━━━━━━━━━
*NET GRAND TOTAL: ₹${grandTotal}*
_${amountInWords}_
━━━━━━━━━━━━━━━━━━━━━━
*PAYMENT DETAILS*
• Terms: ${fullOrder.paymentTerms || (payStatusLabel === 'PAID' ? 'Immediate / PAID' : 'Net 30')}
• Mode: ${fullOrder.paymentMode || fullOrder.paymentMethod || 'Bank Transfer'}
• Status: *${payStatusLabel}*
━━━━━━━━━━━━━━━━━━━━━━
_Official PDF document is attached herewith._
Thank you for choosing *${company}*!
Support: ${supportPhone}`;

    const waUrl = `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
    window.open(waUrl, '_blank');

    // 5. Notify user with helpful feedback
    Swal.fire({
      icon: 'success',
      title: isSampleWa ? 'WhatsApp Ready & Sample PDF Downloaded' : 'WhatsApp Ready & Bill PDF Downloaded',
      html: `
        <div class="text-left text-xs text-slate-600 dark:text-slate-300 space-y-2 pt-1">
          <div class="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg text-emerald-800 dark:text-emerald-200">
            <b>Bill PDF Downloaded:</b> <span class="font-mono font-semibold">${pdfFilename}</span>
          </div>
          <p>WhatsApp has been opened with the clean summary (Customer Order ID only, no PDF link).</p>
          <div class="p-2.5 bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800 rounded-lg text-indigo-800 dark:text-indigo-200">
            <b>Attach PDF on WhatsApp:</b> Drag & drop the downloaded <b>${pdfFilename}</b> file directly into the chat window.
          </div>
        </div>
      `,
      confirmButtonColor: '#4f46e5',
      timer: 5000,
      timerProgressBar: true
    });
  };

  // Resend Invoice / Sample Dispatch Slip via Backend (Email)
  const handleResendEmail = async (order) => {
    const defaultEmail = order.customer?.email || 'mathansethupathy@gmail.com';
    const customerName = order.customer?.name || order.customerName || 'Mathan C';
    const docNo = order.docNo || order.referenceNo || 'SO0001262711';
    const isSampleEmail = order.type === 'Sample Order' || order.orderMode === 'SAMPLE' || Boolean(order.isSample);
    const grandTotal = Number(order.grandTotal || 0).toFixed(2);

    const confirm = await Swal.fire({
      title: isSampleEmail ? 'Dispatch Sample Order Slip?' : 'Dispatch Invoice Document?',
      width: '520px',
      html: `
        <div class="text-left text-xs text-slate-600 dark:text-slate-300 space-y-3 pt-2">
          <div class="p-3 ${isSampleEmail ? 'bg-teal-50/70 dark:bg-teal-950/40 border-teal-100 dark:border-teal-900/50' : 'bg-indigo-50/70 dark:bg-indigo-950/40 border-indigo-100 dark:border-indigo-900/50'} rounded-xl border">
            <div class="flex justify-between items-center mb-1">
              <span class="font-bold ${isSampleEmail ? 'text-teal-950 dark:text-teal-200' : 'text-indigo-950 dark:text-indigo-200'} text-sm">${isSampleEmail ? 'Sample Order' : 'Invoice'} #${docNo}</span>
              <span class="font-black ${isSampleEmail ? 'text-teal-600 dark:text-teal-400' : 'text-indigo-600 dark:text-indigo-400'}">${isSampleEmail ? 'Free Sample' : `₹${grandTotal}`}</span>
            </div>
            <div>Customer: <strong>${customerName}</strong></div>
          </div>
          <div>
            <label class="block font-bold text-slate-700 dark:text-slate-300 text-xs mb-1">
              ${isSampleEmail ? 'Dispatch sample challan PDF to:' : 'Dispatch statutory PDF invoice to:'}
            </label>
            <input id="swal-dispatch-email" type="email" value="${defaultEmail}" 
              class="w-full px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-600 dark:bg-slate-800 dark:text-white font-semibold"
              placeholder="e.g. mathansethupathy@gmail.com" />
          </div>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: '⚡ Yes, Dispatch Now',
      confirmButtonColor: isSampleEmail ? '#0d9488' : '#4f46e5',
      cancelButtonText: 'Cancel',
      focusConfirm: false,
      preConfirm: () => {
        const input = document.getElementById('swal-dispatch-email');
        const emailVal = input ? input.value.trim() : '';
        if (!emailVal || !emailVal.includes('@')) {
          Swal.showValidationMessage('Please enter a valid recipient email');
          return false;
        }
        return emailVal;
      }
    });

    if (!confirm.isConfirmed || !confirm.value) return;

    try {
      Swal.fire({
        title: isSampleEmail ? 'Dispatching Sample Order Slip...' : 'Dispatching Invoice Document...',
        text: 'Generating PDF vector and emailing...',
        allowOutsideClick: false,
        didOpen: () => Swal.showLoading()
      });

      await api.post(`/orders/${order.id}/resend`, { targetEmail: confirm.value });

      Swal.fire({
        icon: 'success',
        title: isSampleEmail ? 'Sample Slip Dispatched!' : 'Invoice Dispatched!',
        text: `Sent to ${confirm.value}`,
        timer: 2000,
        showConfirmButton: false,
        toast: true,
        position: 'top-end'
      });
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Dispatch Failed',
        text: err?.response?.data?.error || err.message,
        confirmButtonColor: '#4f46e5'
      });
    }
  };

  // Transition Order to 'In Production'
  const handleStartProduction = async (order) => {
    const confirm = await Swal.fire({
      title: 'Start Production?',
      html: `<div class="text-xs text-slate-500">
        Move order <strong class="text-slate-800 dark:text-slate-200">${order.docNo || order.referenceNo}</strong> into manufacturing execution stage.
      </div>`,
      icon: 'info',
      showCancelButton: true,
      confirmButtonText: 'Start Production',
      confirmButtonColor: '#f59e0b'
    });

    if (!confirm.isConfirmed) return;

    try {
      await api.post(`/orders/${order.id}/start-production`);
      Swal.fire({
        icon: 'success',
        title: 'Order In Production',
        text: `Order ${order.docNo || order.referenceNo} is now queued for manufacturing.`,
        timer: 1500,
        showConfirmButton: false,
        toast: true,
        position: 'top-end'
      });
      fetchSales();
      if (selectedOrder?.id === order.id) {
        setSelectedOrder(prev => ({ ...prev, status: 'In Production' }));
      }
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Action Failed',
        text: err?.response?.data?.error || err.message,
        confirmButtonColor: '#4f46e5'
      });
    }
  };

  // Convert Quotation to Confirmed Sales Order
  const handleConvertToOrder = async (order) => {
    if (!order || convertingOrderId) return;
    // If quotation is already converted, don't attempt to re-convert; prompt to view the converted order!
    if (order.status === 'Converted' || order.isConvertedQuote || (order.childOrders && order.childOrders.length > 0)) {
      const child = order.childOrders?.[0] || order.convertedToOrder || order.documentChain?.find(d => d.type === 'Sales Order');
      Swal.fire({
        icon: 'info',
        title: 'Already Converted',
        html: `<div class="text-xs text-slate-600 dark:text-slate-300">
          Quotation <b class="font-mono text-purple-700 dark:text-purple-300">${order.docNo || order.referenceNo}</b> has already been converted to Sales Order <b class="font-mono text-blue-700 dark:text-blue-300">#${child?.docNo || 'SO'}</b>.
        </div>`,
        showCancelButton: true,
        confirmButtonText: child ? `Open Sales Order #${child.docNo}` : 'View Document Flow',
        confirmButtonColor: '#2563eb',
        cancelButtonText: 'Close'
      }).then(res => {
        if (res.isConfirmed) {
          if (child) {
            setSelectedOrder(child);
            setSearchParams({ id: child.id });
          } else {
            openDocumentFlowModal(order);
          }
        }
      });
      return;
    }

    const confirm = await Swal.fire({
      title: 'Convert to Sales Order?',
      html: `<div class="text-xs text-slate-500">
        Confirm Quotation <strong class="text-slate-800 dark:text-slate-200">${order.docNo || order.referenceNo}</strong> into a firm Sales Order for production.
      </div>`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Convert to Order',
      confirmButtonColor: '#2563eb'
    });

    if (!confirm.isConfirmed) return;

    setConvertingOrderId(order.id);
    try {
      const res = await api.post(`/orders/${order.id}/convert-to-order`);
      Swal.fire({
        icon: 'success',
        title: 'Order Confirmed',
        text: `Quotation converted to Sales Order #${res.data?.docNo || res.data?.referenceNo}`,
        timer: 1500,
        showConfirmButton: false,
        toast: true,
        position: 'top-end'
      });
      fetchSales();
      if (selectedOrder?.id === order.id) {
        setSelectedOrder(res.data);
      }
    } catch (err) {
      console.error(err);
      if (err?.response?.data?.alreadyConverted) {
        Swal.fire({
          icon: 'info',
          title: 'Already Converted',
          html: `<div class="text-xs text-slate-600 dark:text-slate-300">
            ${err.response.data.message || 'This quotation has already been converted to an order.'}
          </div>`,
          showCancelButton: true,
          confirmButtonText: err.response.data.convertedDocNo ? `Open Sales Order #${err.response.data.convertedDocNo}` : 'View Flow',
          confirmButtonColor: '#2563eb'
        }).then(dlg => {
          if (dlg.isConfirmed && err.response.data.convertedOrderId) {
            setSelectedOrder({ id: err.response.data.convertedOrderId });
            setSearchParams({ id: err.response.data.convertedOrderId });
          }
        });
      } else {
        Swal.fire({
          icon: 'error',
          title: 'Conversion Failed',
          text: err?.response?.data?.error || err.message,
          confirmButtonColor: '#4f46e5'
        });
      }
    } finally {
      setConvertingOrderId(null);
    }
  };

  const escapeAuditHtml = (val) =>
    String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const fetchDeletedAudit = async ({ type = deletedAuditFilter, search = deletedAuditSearch } = {}) => {
    setLoadingDeletedAudit(true);
    try {
      const res = await api.get('/orders/deleted-audit', {
        params: { limit: 200, type, search }
      });
      setDeletedAuditRecords(Array.isArray(res.data?.records) ? res.data.records : []);
      setDeletedAuditMeta({
        total: Number(res.data?.total || 0),
        auditFilePath: res.data?.auditFilePath || 'apps/backend/audit/deleted-sales-orders.jsonl'
      });
    } catch (err) {
      console.error('Failed to load deleted sales audit:', err);
      Swal.fire({
        icon: 'error',
        title: 'Audit Load Failed',
        text: err?.response?.data?.error || err.message,
        confirmButtonColor: '#4f46e5'
      });
    } finally {
      setLoadingDeletedAudit(false);
    }
  };

  const openDeletedAuditModal = () => {
    setDeletedAuditModalOpen(true);
    fetchDeletedAudit({ type: deletedAuditFilter, search: deletedAuditSearch });
  };

  const handleDeleteOrder = async (order) => {
    if (!order || deletingOrderId || isReadOnly) return;

    const normType = String(order.type || '').trim().toUpperCase();
    if (normType !== 'QUOTATION' && normType !== 'SALES ORDER' && normType !== 'SALES_ORDER') {
      Swal.fire({
        icon: 'error',
        title: 'Delete Not Permitted',
        text: 'Tax Invoices and Retail POS bills are immutable and cannot be deleted. Delete is restricted strictly to Quotations and Sales Orders.',
        confirmButtonColor: '#4f46e5'
      });
      return;
    }

    if (!canDeleteSalesDocument(order, { isReadOnly })) {
      Swal.fire({
        icon: 'warning',
        title: 'Delete Blocked (Conflict)',
        text: `Converted Quotations and Invoiced / Delivered Sales Orders (#${order.docNo || order.referenceNo}) cannot be deleted.`,
        confirmButtonColor: '#4f46e5'
      });
      return;
    }

    const showConflictDialog = (title, message, conflicts = []) => {
      const listHtml = Array.isArray(conflicts) && conflicts.length > 0
        ? `<ul class="mt-2.5 text-left text-xs text-rose-700 dark:text-rose-300 space-y-1 bg-rose-50 dark:bg-rose-950/40 p-3 rounded-xl border border-rose-200 dark:border-rose-900 list-disc pl-6">${conflicts.map(c => `<li>${escapeAuditHtml(c)}</li>`).join('')}</ul>`
        : '';
      return Swal.fire({
        icon: 'warning',
        title: title || 'Delete Blocked (Conflict)',
        html: `<div class="text-xs text-slate-600 dark:text-slate-300">
          <p class="font-semibold">${escapeAuditHtml(message || 'Cannot delete this document due to active ERP dependencies.')}</p>
          ${listHtml}
        </div>`,
        confirmButtonColor: '#4f46e5'
      });
    };

    setDeletingOrderId(order.id);
    try {
      const checkRes = await api.get(`/orders/${order.id}/delete-check`);
      const checkData = checkRes.data || {};
      if (!checkData.allowed) {
        await showConflictDialog(
          checkData.statusCode === 403 ? 'Delete Not Permitted' : 'Delete Conflict Detected',
          checkData.reason,
          checkData.conflicts
        );
        return;
      }

      const checkOrder = checkData.order || order;
      const stockImpact = checkData.stockImpact || { waitingQtyRemoved: 0, reservedQtyReleased: 0, affectedProducts: [] };
      const affected = Array.isArray(stockImpact.affectedProducts) ? stockImpact.affectedProducts : [];
      const docLabel = checkOrder.docNo || order.docNo || order.referenceNo;
      const customerLabel = checkOrder.customerName || order.customerName || 'Customer';
      const grandTotalNum = Number(checkOrder.grandTotal ?? order.grandTotal ?? 0);

      const impactRowsHtml = affected.length > 0
        ? `<div class="mt-2.5 text-left bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-xl p-2.5">
            <div class="text-[11px] font-bold text-amber-800 dark:text-amber-300 mb-1">
              Product Stock & Waiting List Reflection (${affected.length} SKU${affected.length > 1 ? 's' : ''}):
            </div>
            <div class="text-[10.5px] text-amber-700 dark:text-amber-200 mb-1.5">
              Waiting List Removed: <strong>${Number(stockImpact.waitingQtyRemoved || 0)}</strong> · Reserved Stock Released: <strong>${Number(stockImpact.reservedQtyReleased || 0)}</strong>
            </div>
            <ul class="space-y-0.5 text-[10.5px] text-slate-700 dark:text-slate-300 max-h-28 overflow-y-auto">
              ${affected.slice(0, 8).map(p => `<li>• <span class="font-mono font-bold">${escapeAuditHtml(p.productCode || 'SKU')}</span> ${escapeAuditHtml(p.productName)}: −${Number(p.waitingQtyRemoved || 0)} ${escapeAuditHtml(p.uom || 'pcs')}${Number(p.reservedQtyReleased || 0) > 0 ? ` (Release ${Number(p.reservedQtyReleased)} reserved)` : ''}</li>`).join('')}
              ${affected.length > 8 ? `<li class="text-slate-500 italic">+ ${affected.length - 8} more item(s)</li>` : ''}
            </ul>
          </div>`
        : `<div class="mt-2 text-[11px] text-slate-500">All conflict checks passed. Deletion will be permanently written to the audit file and DB AuditLog.</div>`;

      const confirm = await Swal.fire({
        title: `Delete ${order.type}?`,
        html: `<div class="text-xs text-slate-600 dark:text-slate-300">
          <div>Document <strong class="font-mono text-slate-900 dark:text-white">${escapeAuditHtml(docLabel)}</strong> (${escapeAuditHtml(customerLabel)}) · Total <strong>₹${grandTotalNum.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong></div>
          ${impactRowsHtml}
        </div>`,
        icon: 'warning',
        input: 'textarea',
        inputLabel: 'Deletion Reason (logged to Audit File & Audit Log)',
        inputPlaceholder: 'Enter reason for deleting this quotation or sales order (optional)...',
        showCancelButton: true,
        confirmButtonText: `Delete ${order.type === 'Quotation' ? 'Quotation' : 'Sales Order'}`,
        confirmButtonColor: '#e11d48',
        cancelButtonColor: '#64748b'
      });

      if (!confirm.isConfirmed) return;

      const delRes = await api.delete(`/orders/${order.id}`, {
        data: { reason: confirm.value || '' }
      });

      await fetchSales();
      if (selectedOrder?.id === order.id || orderIdParam === order.id) {
        setSelectedOrder(null);
        setSearchParams({});
      }
      if (deletedAuditModalOpen) {
        fetchDeletedAudit();
      }

      Swal.fire({
        icon: 'success',
        title: `${order.type} Deleted`,
        html: `<div class="text-xs text-slate-600 dark:text-slate-300 space-y-1">
          <p>${escapeAuditHtml(delRes.data?.message || `${docLabel} deleted and Waiting List / IN-OUT product stock updated.`)}</p>
          <p class="text-[10.5px] font-mono text-slate-500">Audit ID: ${escapeAuditHtml(delRes.data?.auditRecord?.auditId || 'Recorded')}</p>
        </div>`,
        confirmButtonColor: '#4f46e5'
      });
    } catch (err) {
      console.error('Delete order failed:', err);
      const errData = err?.response?.data;
      if (Array.isArray(errData?.conflicts) && errData.conflicts.length > 0) {
        await showConflictDialog(
          err?.response?.status === 403 ? 'Delete Not Permitted' : 'Delete Conflict Detected',
          errData.error || errData.reason,
          errData.conflicts
        );
      } else {
        Swal.fire({
          icon: 'error',
          title: 'Delete Failed',
          text: errData?.error || err.message,
          confirmButtonColor: '#4f46e5'
        });
      }
    } finally {
      setDeletingOrderId(null);
    }
  };

  // Save updates made to the selected order in the Detailed Studio
  const handleSaveOrderUpdates = async () => {
    if (!selectedOrder) return;
    setIsSaving(true);
    try {
      const payload = {
        deliveryAddress: editForm.shipToAddress,
        billToAddress: editForm.billToAddress,
        shippingMethod: editForm.shippingMethod,
        transporterName: editForm.transporterName,
        vehicleNo: editForm.vehicleNo,
        lrNo: editForm.lrNo,
        ewayBillNo: editForm.ewayBillNo,
        ewayBillDate: editForm.ewayBillDate || null,
        paymentTerms: editForm.paymentTerms,
        paymentStatus: editForm.paymentStatus,
        paymentMode: editForm.paymentMethod,
        amountPaid: Number(editForm.amountPaid || 0),
        placeOfSupply: editForm.placeOfSupply,
        taxRegNo: editForm.taxRegNo,
        internalNote: editForm.internalNote,
        quotationNote: orderTerms || editForm.remarks,
        termsAndConditions: orderTerms,
        paymentDetails: paymentDetails
      };

      const res = await api.patch(`/orders/${selectedOrder.id}/update-details`, payload);
      const updatedOrder = {
        ...selectedOrder,
        ...res.data,
        termsAndConditions: orderTerms,
        quotationNote: orderTerms || editForm.remarks,
        paymentDetails: paymentDetails,
        paymentMode: editForm.paymentMethod
      };
      setSelectedOrder(updatedOrder);
      setOrders(prev => prev.map(o => o.id === selectedOrder.id ? { ...o, ...updatedOrder } : o));
      setIsEditing(false);

      Swal.fire({
        icon: 'success',
        title: 'Order Updated Successfully',
        text: `Order #${selectedOrder.docNo || selectedOrder.referenceNo} has been saved.`,
        timer: 2000,
        showConfirmButton: false,
        toast: true,
        position: 'top-end'
      });
    } catch (err) {
      console.error('Failed to update order', err);
      Swal.fire({
        icon: 'error',
        title: 'Update Failed',
        text: err?.response?.data?.error || err.message,
        confirmButtonColor: '#4f46e5'
      });
    } finally {
      setIsSaving(false);
    }
  };

  // Upload proof photo / doc attachment directly to server directory @[UPLOADS_DIR] prefixed with Order ID
  const handleAttachmentUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !selectedOrder) return;
    setIsUploadingAttachment(true);
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('orderId', selectedOrder.docNo || selectedOrder.referenceNo || 'ORDER');
      const res = await api.post('/orders/upload-attachment', formData, {
        headers: { 'Content-Type': 'multipart/form-data' }
      });
      if (res.data?.url) {
        const newAtt = {
          id: `att_${Date.now()}`,
          url: res.data.url,
          filename: res.data.filename || file.name,
          uploadedAt: new Date().toLocaleDateString('en-GB'),
          fileSize: (file.size / 1024).toFixed(1) + ' KB',
          orderId: res.data.orderId || (selectedOrder.docNo || selectedOrder.referenceNo)
        };
        const updatedAtts = [...attachments, newAtt];
        setAttachments(updatedAtts);

        const attJson = `[[ATTACHMENT:${JSON.stringify(updatedAtts)}]]`;
        const updatedNote = (editForm.internalNote || '').replace(/\[\[ATTACHMENT:.*?\]\]/g, '').trim() + ' ' + attJson;
        setEditForm(prev => ({ ...prev, internalNote: updatedNote }));

        await api.patch(`/orders/${selectedOrder.id}/update-details`, {
          internalNote: updatedNote
        });

        Swal.fire({
          icon: 'success',
          title: 'Attachment Saved',
          text: `Saved to server directory @[UPLOADS_DIR] prefixed with Order ID (${selectedOrder.docNo || selectedOrder.referenceNo}).`,
          timer: 2000,
          showConfirmButton: false,
          toast: true,
          position: 'top-end'
        });
      }
    } catch (err) {
      console.error('Failed to upload attachment', err);
      Swal.fire({
        icon: 'error',
        title: 'Upload Failed',
        text: err?.response?.data?.error || err.message,
        confirmButtonColor: '#4f46e5'
      });
    } finally {
      setIsUploadingAttachment(false);
      if (e.target) e.target.value = '';
    }
  };

  const handleRemoveAttachment = async (attId) => {
    const target = attachments.find(a => a.id === attId);
    const updated = attachments.filter(a => a.id !== attId);
    setAttachments(updated);

    if (target?.url) {
      try {
        await api.post('/orders/delete-attachment', {
          fileUrl: target.url,
          filename: target.filename,
          orderId: selectedOrder?.id,
          orderDocNo: selectedOrder?.docNo || selectedOrder?.referenceNo
        });
      } catch (err) {
        console.error('Failed to delete attachment from server disk:', err);
      }
    }

    if (selectedOrder) {
      const attJson = updated.length > 0 ? `[[ATTACHMENT:${JSON.stringify(updated)}]]` : '';
      const updatedNote = (editForm.internalNote || '').replace(/\[\[ATTACHMENT:.*?\]\]/g, '').trim() + (attJson ? ' ' + attJson : '');
      const updatedUrl = updated.length > 0 ? updated.map(a => a.url).join(', ') : null;
      setEditForm(prev => ({ ...prev, internalNote: updatedNote }));
      await api.patch(`/orders/${selectedOrder.id}/update-details`, {
        internalNote: updatedNote,
        attachmentUrl: updatedUrl
      });
    }
  };

  // Pagination calculations - when pageSize is 'ALL', display all records fully
  const totalPages = pageSize === 'ALL' ? 1 : Math.ceil(filteredOrders.length / Number(pageSize));
  const paginatedOrders = pageSize === 'ALL'
    ? filteredOrders
    : filteredOrders.slice(
        (currentPage - 1) * Number(pageSize),
        currentPage * Number(pageSize)
      );

  // Page-wise visible rows and totals (aligned with Group by Flow / Pagination state)
  const visibleOrders = useMemo(
    () => (groupByChain ? groupedChains.flatMap((grp) => grp.orders) : paginatedOrders),
    [groupByChain, groupedChains, paginatedOrders]
  );
  const pageTotals = useMemo(
    () => computeSalesPageTotals(visibleOrders),
    [visibleOrders]
  );
  const displayPageNumber = (pageSize === 'ALL' || groupByChain) ? 1 : currentPage;
  const desktopColCount = showTaxCols ? 10 : 8;

  // ─────────────────────────────────────────────────────────────────────────────
  // ── DETAILED VIEW: COMPLETE SAP ENTERPRISE DOCUMENT STUDIO ON ORDER CLICK ───
  // ─────────────────────────────────────────────────────────────────────────────
  if (orderIdParam) {
    if (loadingDetail) {
      return (
        <div className="min-h-[70vh] flex flex-col items-center justify-center text-slate-400 gap-3">
          <RefreshCw className="w-8 h-8 animate-spin text-indigo-500" />
          <span className="text-sm font-semibold">Loading Complete SAP Document Studio...</span>
        </div>
      );
    }

    if (!selectedOrder) {
      return (
        <div className="p-6 max-w-4xl mx-auto text-center space-y-4">
          <AlertTriangle className="w-12 h-12 text-rose-500 mx-auto" />
          <h2 className="text-lg font-bold text-slate-800 dark:text-white">Order Record Not Found</h2>
          <Button onClick={() => setSearchParams({})} className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl">
            Back to Sales Log
          </Button>
        </div>
      );
    }

    const isPos = selectedOrder.type === 'POS';
    const isQuote = selectedOrder.type === 'Quotation';
    const isSample = selectedOrder.type === 'Sample Order' || selectedOrder.orderMode === 'SAMPLE' || Boolean(selectedOrder.isSample);
    const isNeedPlanning = selectedOrder.status === 'Waiting for Production' || selectedOrder.orderMode === 'NEED_PLANNING';
    const isSO = selectedOrder.type === 'Sales Order';
    const isInvoice = selectedOrder.type === 'Invoice';
    const isPaid = (editForm.paymentStatus || selectedOrder.paymentStatus) === 'PAID';
    const isPaidLocked = ['PAID', 'SUCCESS'].includes(String(selectedOrder.paymentStatus || '').toUpperCase());

    const isConvertedQuote = isQuote && (
      selectedOrder.status === 'Converted' ||
      selectedOrder.isConvertedQuote ||
      (selectedOrder.childOrders && selectedOrder.childOrders.length > 0)
    );
    const isInvoicedOrder = isSO && (
      selectedOrder.status === 'Delivered' ||
      selectedOrder.isInvoicedOrder ||
      (selectedOrder.childOrders && selectedOrder.childOrders.some(c => c.type === 'Invoice' || c.orderType === 'Invoice'))
    );
    const isDeliveredSelected = String(selectedOrder.status || '').trim().toLowerCase().includes('delivered');
    const isInvoicedOrDeliveredSelected = isInvoice || isInvoicedOrder || isDeliveredSelected;
    const isOrderLocked = isConvertedQuote || isInvoicedOrder;

    const clientCustName = selectedOrder.customer?.name || selectedOrder.customerName || (isPos ? 'Walk-in Cash Customer' : 'Unregistered Client');
    const clientCustPhone = selectedOrder.customer?.phone || selectedOrder.customerPhone || 'N/A';
    const clientContactPerson = selectedOrder.customer?.contactPerson || 'N/A';
    const clientGstin = editForm.taxRegNo || selectedOrder.customer?.gstin || selectedOrder.taxRegNo || '33AAAAA0000A1Z5';
    const clientRefNo = selectedOrder.customerRefNo || selectedOrder.referenceNo || 'PO-2026-REF';

    // Financial breakdown values
    const itemsList = selectedOrder.items || [];
    // Only non-packing line items (Products and Raw Materials) belong to Total Product Amount
    const productLines = itemsList.filter(item => !item.isPackingCharge && !item.is_packing_charge);
    const categoryBifurcationData = computeCategoryBifurcation(productLines);
    const totalProductAmount = productLines.reduce((sum, item) => sum + (Number(item.unitPrice || 0) * Number(item.quantity || 0)), 0);
    const totalBeforeDiscount = itemsList.reduce((sum, item) => sum + (Number(item.unitPrice || 0) * Number(item.quantity || 0)), 0);
    const lineDiscountTotal = itemsList.reduce((sum, item) => sum + (Number(item.discount || 0) * Number(item.quantity || 0)), 0);
    const discountVal = Number(selectedOrder.discountValue || lineDiscountTotal || 0);
    const freightVal = Number(selectedOrder.freight || 0);
    const loadingVal = Number(selectedOrder.loadingCharges || 0);
    const packingLinesSum = itemsList
      .filter(it => it.isPackingCharge || it.is_packing_charge)
      .reduce((sum, it) => sum + (Number(it.subtotal) || (Number(it.quantity || 1) * Number(it.unitPrice || 0))), 0);
    const packingVal = Math.max(Number(selectedOrder.packingCharges || 0), packingLinesSum);
    const otherVal = Number(selectedOrder.otherCharges || 0);
    const taxableSubtotal = Number(selectedOrder.totalSubtotal || (totalBeforeDiscount - lineDiscountTotal) || 0);

    const activeChargeNames = [];
    if (packingVal > 0) activeChargeNames.push('Packing');
    if (loadingVal > 0) activeChargeNames.push('Loading');
    if (freightVal > 0) activeChargeNames.push('Freight');
    if (otherVal > 0) activeChargeNames.push('Other Charges');

    let productAndChargesLabel = 'Total Product Amount';
    if (activeChargeNames.length === 1) {
      productAndChargesLabel = `Total Product & ${activeChargeNames[0]} Amount`;
    } else if (activeChargeNames.length === 2) {
      productAndChargesLabel = `Total Product, ${activeChargeNames[0]} & ${activeChargeNames[1]}`;
    } else if (activeChargeNames.length > 2) {
      productAndChargesLabel = 'Total Product & Charges Amount';
    }

    const totalProductAndCharges = Math.max(0, totalProductAmount - discountVal) + freightVal + loadingVal + packingVal + otherVal;
    const cgstVal = Number(selectedOrder.cgst || 0);
    const sgstVal = Number(selectedOrder.sgst || 0);
    const igstVal = Number(selectedOrder.igst || 0);
    const totalGstTax = cgstVal + sgstVal + igstVal;
    const isInterState = String(editForm.placeOfSupply || '33') !== '33';
    const ancCodes = getOrderAncillaryTaxCodes(selectedOrder);
    const freightRate = getTaxRateFromCode(selectedOrder.freightTaxCode || ancCodes.freightTaxCode, Number(selectedOrder.freightRate !== undefined ? selectedOrder.freightRate : (selectedOrder.freightGst !== false ? 18 : 0)));
    const packingItemRate = itemsList.find(it => it.isPackingCharge || it.is_packing_charge)?.gstRate;
    const packingRate = getTaxRateFromCode(selectedOrder.packingTaxCode || ancCodes.packingTaxCode, Number(selectedOrder.packingChargesRate || selectedOrder.packingRate || packingItemRate || 5));
    const loadingRate = getTaxRateFromCode(selectedOrder.loadingTaxCode || ancCodes.loadingTaxCode, Number(selectedOrder.loadingChargesRate || selectedOrder.loadingRate || 0));
    const otherRate = getTaxRateFromCode(selectedOrder.otherTaxCode || ancCodes.otherTaxCode, Number(selectedOrder.otherChargesRate || selectedOrder.otherRate || 0));

    const freightRateLabel = formatChargeGstLabel('Freight & Logistics Charges', freightRate, isInterState);
    const packingRateLabel = formatChargeGstLabel('Package Charges', packingRate, isInterState);
    const loadingRateLabel = formatChargeGstLabel('Loading Charges', loadingRate, isInterState);
    const otherRateLabel = formatChargeGstLabel('Other Charges', otherRate, isInterState);

    const orderGstSlabs = computeOrderGstSlabs(selectedOrder, isInterState);
    const exactNetGrand = totalProductAndCharges + totalGstTax;
    const targetRounded = Math.round(exactNetGrand);
    const isCloseToDbTotal = Math.abs(Number(selectedOrder.grandTotal || 0) - targetRounded) <= 1.05;
    const grandTotalVal = isCloseToDbTotal ? Number(selectedOrder.grandTotal) : targetRounded;
    const roundOffVal = isCloseToDbTotal && selectedOrder.roundOff !== undefined ? Number(selectedOrder.roundOff) : Math.round((targetRounded - exactNetGrand) * 100) / 100;
    const advancePaidVal = Number(editForm.amountPaid || 0);
    const balanceDueVal = Math.max(0, grandTotalVal - advancePaidVal);
    const amountInWords = numberToWordsINR(grandTotalVal);

    return (
      <div className="w-full max-w-full px-3 sm:px-6 lg:px-8 py-4 sm:py-5 space-y-4 mx-auto transition-all duration-300 animate__animated animate__fadeIn font-sans">
        
        {/* TOP CONTROLS & BREADCRUMB BAR */}
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-0.5 min-w-0 w-full md:w-auto">
            <button 
              onClick={() => setSearchParams({})}
              className="inline-flex items-center gap-1.5 text-xs font-black text-indigo-600 dark:text-indigo-400 hover:underline mb-1 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" /> Back to All Sales Transactions
            </button>
            <div className="flex items-center gap-2 sm:gap-2.5 flex-wrap">
              <h1 className="text-lg sm:text-xl lg:text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2 break-words min-w-0">
                {isPos ? <ShoppingBag className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-500 shrink-0" /> : isSample ? <Gift className="w-5 h-5 sm:w-6 sm:h-6 text-teal-500 shrink-0" /> : <FileText className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-500 shrink-0" />}
                <span className="break-all sm:break-normal">{isPos ? 'Retail POS Transaction' : isSample ? 'Sample Order Dispatch' : 'Sales Document Studio'}: {selectedOrder.docNo || selectedOrder.referenceNo}</span>
              </h1>

              {/* Commercial Mode Badges */}
              {isSample && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-teal-100 text-teal-900 dark:bg-teal-950/60 dark:text-teal-300 border border-teal-300 dark:border-teal-800">
                  🎁 Sample Order (Free Sample • Stock Deducted)
                </span>
              )}
              {isPos && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800">
                  ⚡ Retail POS (Walk-in Counter)
                </span>
              )}
              {isNeedPlanning && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500 animate-ping" />
                  ⚙️ Need Production (Make-to-Order)
                </span>
              )}
              {isSO && !isNeedPlanning && (
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider flex items-center gap-1 ${
                  isInvoicedOrder
                    ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                    : 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-300 dark:border-amber-800'
                }`}>
                  {isInvoicedOrder ? <Lock className="w-3 h-3 text-emerald-600" /> : <Factory className="w-3 h-3 text-amber-600 animate-pulse" />}
                  {isInvoicedOrder ? '🛒 Sales Order (Invoiced & Locked)' : '⚙️ Sales Order (Need Production)'}
                </span>
              )}
              {isQuote && (
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider flex items-center gap-1 ${
                  isConvertedQuote
                    ? 'bg-purple-100 text-purple-900 dark:bg-purple-950/60 dark:text-purple-300 border border-purple-300 dark:border-purple-800'
                    : 'bg-purple-50 text-purple-800 dark:bg-purple-950/40 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                }`}>
                  {isConvertedQuote ? <Lock className="w-3 h-3 text-purple-600" /> : null}
                  {isConvertedQuote ? '📄 Quotation (Converted & Locked)' : '📄 Price Quotation (Bid)'}
                </span>
              )}
              {isInvoice && (
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider bg-indigo-100 text-indigo-900 dark:bg-indigo-950/60 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-800">
                  💼 Tax Invoice (B2B Billing)
                </span>
              )}

              {/* Payment Status Badge (hidden for Free Sample Orders) */}
              {!isSample && (
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-black uppercase tracking-wider inline-flex items-center gap-1 ${
                  isPaid
                    ? 'bg-emerald-500/10 text-emerald-600 border border-emerald-500/20'
                    : 'bg-amber-500/10 text-amber-600 border border-amber-500/20'
                }`}>
                  {isPaidLocked && <Lock className="w-3 h-3" />}
                  {isPaidLocked ? 'PAID (LOCKED)' : (editForm.paymentStatus || selectedOrder.paymentStatus || 'PAID')}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {isSample
                ? 'Free sample dispatch & warehouse stock audit: line items, logistics, inventory batch cost, document proofs, and dispatch slip PDF.'
                : 'Interactive SAP document viewer: line items, logistics, accounting, GST ledger, document proofs, and live PDF.'}
            </p>
          </div>

          {/* Action Buttons Header */}
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-start md:justify-end">
            
            {/* View Switcher: Document Studio vs Vector PDF */}
            <div className="inline-flex flex-wrap max-w-full bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setActiveStudioTab('contents')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  activeStudioTab !== 'pdf'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                📋 Document Studio
              </button>
              <button
                type="button"
                onClick={() => setActiveStudioTab('pdf')}
                className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                  activeStudioTab === 'pdf'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                📄 Printable PDF
              </button>
            </div>

            {/* Print Slip (Only if POS) */}
            {isPos && (
              <Button 
                onClick={() => {
                  setLayoutMode('POS');
                  setActiveStudioTab('pdf');
                  setTimeout(handlePrintActivePdf, 300);
                }} 
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer h-9 px-3 flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Print 80mm Slip
              </Button>
            )}

            <Button 
              onClick={handleDownloadActivePdf} 
              variant="outline"
              className="border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold rounded-xl h-9 px-3 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 mr-1" /> PDF
            </Button>

            {/* WhatsApp Direct Share */}
            <Button
              type="button"
              onClick={() => handleShareWhatsApp(selectedOrder)}
              className="bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer h-9 px-3 flex items-center gap-1.5"
              title="Share via WhatsApp Web"
            >
              <WhatsAppIcon className="w-3.5 h-3.5" /> WhatsApp
            </Button>

            {/* Email Dispatch */}
            <Button
              type="button"
              onClick={() => handleResendEmail(selectedOrder)}
              variant="outline"
              className="border-indigo-200 dark:border-indigo-800 text-indigo-700 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 text-xs font-bold rounded-xl h-9 px-3 cursor-pointer flex items-center gap-1.5"
              title="Send Invoice to Email"
            >
              <Mail className="w-3.5 h-3.5" /> Email
            </Button>

            {/* Conditional Action: View Mode (Edit buttons) vs Edit Mode (Save & Cancel buttons) */}
            {!isEditing && !isOrderLocked && canDeleteSalesDocument(selectedOrder, { isReadOnly }) && (
              <Button
                type="button"
                variant="outline"
                disabled={deletingOrderId === selectedOrder.id}
                onClick={() => handleDeleteOrder(selectedOrder)}
                className="border-rose-200 dark:border-rose-800 bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 dark:text-rose-400 text-xs font-bold rounded-xl h-9 px-3 cursor-pointer flex items-center gap-1.5"
                title={`Delete ${selectedOrder.type} (Audit logged & updates IN/OUT product stock)`}
              >
                {deletingOrderId === selectedOrder.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Trash2 className="w-3.5 h-3.5" />
                )}
                <span>Delete {selectedOrder.type === 'Quotation' ? 'Quotation' : 'Order'}</span>
              </Button>
            )}

            {!isEditing ? (
              isOrderLocked || isInvoicedOrDeliveredSelected ? (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <div
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-500 dark:text-slate-400 text-xs font-bold shadow-xs"
                    title={isConvertedQuote ? "Quotation converted to Sales Order cannot be changed, edited, or deleted" : "Invoiced / Delivered document details are fixed. Only payment status and courier details can be updated."}
                  >
                    <Lock className="w-3.5 h-3.5 text-amber-500" />
                    <span>{isConvertedQuote ? 'Document Locked (Immutable)' : 'Locked • Payment & Courier Only'}</span>
                  </div>
                  {isInvoicedOrDeliveredSelected && !isReadOnly && (
                    <Button
                      type="button"
                      onClick={() => setPaymentEditOrder(selectedOrder)}
                      className="bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs h-8 px-3 rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer"
                      title="Edit Payment Status Only (other invoice details are locked)"
                    >
                      <CreditCard className="w-3.5 h-3.5" /> Edit Payment
                    </Button>
                  )}
                  {(isInvoice || isSO) && !isReadOnly && (
                    <button
                      type="button"
                      onClick={() => setTrackingModalOrder(selectedOrder)}
                      className={`h-8 w-8 rounded-xl flex items-center justify-center border shadow-xs transition-transform active:scale-95 cursor-pointer ${
                        selectedOrder.shipmentTracking
                          ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                          : 'bg-cyan-50 hover:bg-cyan-100 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300 border-cyan-300 dark:border-cyan-700'
                      }`}
                      title={selectedOrder.shipmentTracking ? `Update Courier Tracking (${selectedOrder.shipmentTracking.courierCompany}: ${selectedOrder.shipmentTracking.awbNumber})` : 'Add Courier & Shipment Tracking Details'}
                      aria-label="Update courier details"
                    >
                      <Truck className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {/* Edit Order in SAP Studio / POS */}
                  {selectedOrder.type === 'POS' ? (
                    <Button
                      type="button"
                      onClick={() => navigate(`/sales/billing?edit=${selectedOrder.id}&from=/sales/list`)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs h-9 px-3.5 rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer"
                      title="Edit this POS transaction in Billing / POS Desk"
                    >
                      <ShoppingBag className="w-3.5 h-3.5" /> Edit with POS
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      onClick={() => navigate(`/sales/order?edit=${selectedOrder.id}&from=/sales/list`)}
                      className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs h-9 px-3.5 rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer"
                      title="Edit line items and full parameters in SAP Studio"
                    >
                      <FileText className="w-3.5 h-3.5" /> Edit in Studio
                    </Button>
                  )}

                  {/* Change Logistics Button */}
                  <Button
                    type="button"
                    onClick={() => {
                      setActiveStudioTab('logistics');
                      setIsEditing(true);
                    }}
                    variant="outline"
                    className="border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-50 dark:hover:bg-indigo-950/40 font-bold text-xs h-9 px-3.5 rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer"
                    title="Update delivery addresses, transporter, vehicle, and dispatch logistics"
                  >
                    <Truck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" /> Change Logistics
                  </Button>
                </>
              )
            ) : (
              <>
                {/* Save Logistics button - ONLY displayed when editing */}
                <Button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveOrderUpdates}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-black rounded-xl shadow-xs cursor-pointer h-9 px-3.5 flex items-center gap-1.5 disabled:opacity-50"
                  title="Save all changes to logistics and dispatch details"
                >
                  {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{isSaving ? 'Saving...' : 'Save Logistics'}</span>
                </Button>

                {/* Cancel Edit Button */}
                <Button
                  type="button"
                  onClick={() => {
                    resetEditForm(selectedOrder);
                    setIsEditing(false);
                  }}
                  variant="outline"
                  className="border-rose-200 dark:border-rose-800 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-bold rounded-xl h-9 px-3 cursor-pointer flex items-center gap-1.5"
                  title="Discard changes and exit edit mode"
                >
                  <X className="w-3.5 h-3.5" /> Cancel
                </Button>
              </>
            )}

            {/* Plan / Start Production Work Order */}
            {isNeedPlanning ? (
              <Button
                type="button"
                onClick={() => navigate(`/production/new?orderId=${selectedOrder.id}`, { state: { orderId: selectedOrder.id, triggerType: 'Order-Based' } })}
                className="bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-black rounded-xl shadow-xs cursor-pointer h-9 px-3.5 flex items-center gap-1.5"
                title="Open Production Planning Work Order"
              >
                <Play className="w-3.5 h-3.5 fill-slate-950" /> Plan Work Order
              </Button>
            ) : !isSample && selectedOrder.status === 'Confirmed' ? (
              <Button
                type="button"
                onClick={() => handleStartProduction(selectedOrder)}
                className="bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer h-9 px-3 flex items-center gap-1.5"
                title="Send to Production"
              >
                <Play className="w-3.5 h-3.5" /> Start Production
              </Button>
            ) : null}

            {/* View Document Flow & History Button */}
            <Button
              type="button"
              onClick={() => openDocumentFlowModal(selectedOrder)}
              className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:hover:bg-indigo-900 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-xs font-bold rounded-xl shadow-xs cursor-pointer h-9 px-3 flex items-center gap-1.5"
              title="View Document Flow & Lifecycle History"
            >
              <GitFork className="w-3.5 h-3.5" /> Document Flow
            </Button>

            {/* Convert Quotation to Order OR View Converted Order */}
            {isQuote && (selectedOrder.status === 'Converted' || selectedOrder.isConvertedQuote || (selectedOrder.childOrders && selectedOrder.childOrders.length > 0)) ? (
              <Button
                type="button"
                onClick={() => {
                  const child = selectedOrder.childOrders?.[0] || selectedOrder.convertedToOrder || selectedOrder.documentChain?.find(d => d.type === 'Sales Order');
                  if (child) {
                    setSelectedOrder(child);
                    setSearchParams({ id: child.id });
                  } else {
                    openDocumentFlowModal(selectedOrder);
                  }
                }}
                className="bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer h-9 px-3 flex items-center gap-1.5"
                title="View Converted Sales Order"
              >
                <CheckCheck className="w-3.5 h-3.5" /> View Sales Order #{selectedOrder.childOrders?.[0]?.docNo || 'SO'}
              </Button>
            ) : isQuote ? (
              <Button
                type="button"
                disabled={convertingOrderId === selectedOrder.id}
                onClick={() => handleConvertToOrder(selectedOrder)}
                className="bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer h-9 px-3 flex items-center gap-1.5 disabled:opacity-50"
                title="Convert Quotation to Confirmed Order"
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> {convertingOrderId === selectedOrder.id ? 'Converting...' : 'Convert to Order'}
              </Button>
            ) : null}

            {/* Convert to Tax Invoice OR View Converted Tax Invoice */}
            {isSO && isInvoicedOrder ? (
              <Button
                type="button"
                onClick={() => {
                  const child = selectedOrder.childOrders?.find(c => c.type === 'Invoice' || c.orderType === 'Invoice') || selectedOrder.invoicedToOrder || selectedOrder.documentChain?.find(d => d.type === 'Invoice');
                  if (child) {
                    setSelectedOrder(child);
                    setSearchParams({ id: child.id });
                  } else {
                    openDocumentFlowModal(selectedOrder);
                  }
                }}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer h-9 px-3.5 flex items-center gap-1.5"
                title="View Converted Tax Invoice"
              >
                <CheckCheck className="w-3.5 h-3.5" /> View Tax Invoice #{selectedOrder.childOrders?.find(c => c.type === 'Invoice' || c.orderType === 'Invoice')?.docNo || 'INV'}
              </Button>
            ) : isSO && !isInvoicedOrder ? (
              <div className="flex items-center gap-1.5 flex-wrap">
                <Button
                  type="button"
                  onClick={() => navigate(`/production/standard/add?salesOrderId=${selectedOrder.id}`)}
                  className="bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer h-9 px-3.5 flex items-center gap-1.5"
                  title="Convert to Standard Production Batch"
                >
                  <Factory className="w-3.5 h-3.5" /> Produce (Standard Batch)
                </Button>
                {selectedOrder.status !== 'Delivered' && (
                  <Button
                    type="button"
                    onClick={() => navigate(`/sales/order?convertFrom=${selectedOrder.id}&mode=INVOICE`)}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer h-9 px-3.5 flex items-center gap-1.5"
                    title="Convert to Tax Invoice"
                  >
                    <ArrowRight className="w-3.5 h-3.5" /> Convert to Invoice
                  </Button>
                )}
              </div>
            ) : isSO && selectedOrder.status !== 'Delivered' && (
              <Button
                type="button"
                onClick={() => navigate(`/sales/order?convertFrom=${selectedOrder.id}&mode=INVOICE`)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer h-9 px-3.5 flex items-center gap-1.5"
                title="Convert to Tax Invoice"
              >
                <ArrowRight className="w-3.5 h-3.5" /> Convert to Invoice
              </Button>
            )}
          </div>
        </div>

        {/* ── LINKED DOCUMENT FLOW BANNER (IF CONNECTED CHAIN) ── */}
        {selectedOrder.documentChain && selectedOrder.documentChain.length > 1 && (
          <div className="bg-gradient-to-r from-indigo-50/80 via-purple-50/60 to-blue-50/80 dark:from-indigo-950/40 dark:via-purple-950/30 dark:to-blue-950/40 border border-indigo-200 dark:border-indigo-800 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[11px] font-black uppercase text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
                <GitFork className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" /> Linked Flow:
              </span>
              {selectedOrder.documentChain.map((doc, dIdx) => (
                <span key={doc.id} className="flex items-center gap-1">
                  {dIdx > 0 && <span className="text-slate-400 dark:text-slate-500 text-xs">→</span>}
                  <button
                    type="button"
                    onClick={() => {
                      if (doc.id !== selectedOrder.id) {
                        setSearchParams({ id: doc.id });
                      }
                    }}
                    className={`px-2.5 py-1 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer flex items-center gap-1 ${
                      doc.id === selectedOrder.id
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : doc.type === 'Quotation'
                        ? 'bg-purple-100 dark:bg-purple-900/60 text-purple-800 dark:text-purple-300 hover:bg-purple-200 border border-purple-200 dark:border-purple-800'
                        : doc.type === 'Sales Order'
                        ? 'bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-300 hover:bg-blue-200 border border-blue-200 dark:border-blue-800'
                        : 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-300 hover:bg-indigo-200 border border-indigo-200 dark:border-indigo-800'
                    }`}
                  >
                    <span>{doc.docNo || doc.referenceNo}</span>
                    <span className="text-[9px] font-sans font-semibold opacity-80">({doc.type})</span>
                  </button>
                </span>
              ))}
            </div>
            <button
              type="button"
              onClick={() => openDocumentFlowModal(selectedOrder)}
              className="px-3.5 py-1.5 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-indigo-700 dark:text-indigo-300 text-xs font-bold rounded-xl border border-indigo-300 dark:border-indigo-700 shadow-xs flex items-center gap-1.5 cursor-pointer shrink-0"
            >
              <History className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
              <span>Conversion History</span>
            </button>
          </div>
        )}

        {/* ── TOP SAP DOCUMENT HEADER CARD (CUSTOMER * & DOCUMENT DETAILS) ── */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5 shadow-xs text-xs space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6">
            
            {/* Left Column: Customer * / Business Partner (Cols 7) */}
            <div className="lg:col-span-7 space-y-2.5">
              <div className="flex items-center justify-between flex-wrap gap-1 border-b border-slate-200 dark:border-slate-800 pb-1.5">
                <span className="font-extrabold text-slate-800 dark:text-white uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-indigo-600" /> Customer / Business Partner *
                </span>
                <span className="text-[10px] text-slate-400 font-mono">
                  ID: {selectedOrder.customerId?.substring(0, 10) || 'WALK-IN'}
                </span>
              </div>

              {/* Customer Name */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-0">
                <label className="sm:w-32 text-slate-500 font-bold shrink-0">Customer Name *</label>
                <div className="flex-1 min-w-0 font-black text-slate-900 dark:text-white text-sm break-words">
                  {clientCustName}
                </div>
              </div>

              {/* Contact Person */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-0">
                <label className="sm:w-32 text-slate-500 font-medium shrink-0">Contact Person</label>
                <div className="flex-1 min-w-0 text-slate-700 dark:text-slate-300 font-semibold break-words">
                  {clientContactPerson}
                </div>
              </div>

              {/* Contact Phone */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-0">
                <label className="sm:w-32 text-slate-500 font-medium shrink-0">Contact Phone</label>
                <div className="flex-1 min-w-0 font-mono text-slate-700 dark:text-slate-300 font-bold break-all">
                  {clientCustPhone}
                </div>
              </div>

              {/* Customer Ref. No. */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-0.5 sm:gap-0">
                <label className="sm:w-32 text-slate-500 font-medium shrink-0">Customer Ref. No.</label>
                <div className="flex-1 min-w-0 font-mono text-indigo-600 dark:text-indigo-400 font-bold break-all">
                  {clientRefNo}
                </div>
              </div>

              {/* Ship To Address */}
              <div className="flex flex-col sm:flex-row sm:items-start gap-0.5 sm:gap-0">
                <label className="sm:w-32 text-slate-500 font-medium shrink-0 sm:pt-0.5">Ship To Address</label>
                <div className="flex-1 min-w-0 text-slate-700 dark:text-slate-300 leading-relaxed font-medium break-words">
                  {editForm.shipToAddress || 'Factory Gate / Store Delivery'}
                </div>
              </div>
            </div>

            {/* Right Column: Document Information (Cols 5) */}
            <div className="lg:col-span-5 space-y-2.5 pt-3 border-t border-slate-200 dark:border-slate-800 lg:pt-0 lg:border-t-0 lg:pl-6 lg:border-l lg:border-slate-200 dark:lg:border-slate-800">
              <div className="border-b border-slate-200 dark:border-slate-800 pb-1.5">
                <span className="font-extrabold text-slate-800 dark:text-white uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-amber-500" /> Document Information
                </span>
              </div>

              {/* Document No & Series */}
              <div className="flex items-center justify-between sm:justify-start flex-wrap gap-1">
                <label className="sm:w-28 text-slate-500 font-medium shrink-0">Document No.</label>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-[11px]">
                    {selectedOrder.documentSeries || 'Primary'}
                  </span>
                  <span className="font-mono font-black text-slate-900 dark:text-white text-sm break-all">
                    {selectedOrder.docNo || selectedOrder.referenceNo}
                  </span>
                  <span className="text-slate-400 font-mono text-[10px]">- | 0</span>
                </div>
              </div>

              {/* Status */}
              <div className="flex items-center justify-between sm:justify-start flex-wrap gap-1">
                <label className="sm:w-28 text-slate-500 font-medium shrink-0">Status</label>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full font-bold text-xs bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800">
                    {selectedOrder.status}
                  </span>
                  <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                    isSample
                      ? 'bg-teal-100 text-teal-900 dark:bg-teal-900/40 dark:text-teal-300'
                      : isNeedPlanning 
                      ? 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-300' 
                      : isQuote 
                      ? 'bg-purple-100 text-purple-900 dark:bg-purple-900/40 dark:text-purple-300'
                      : isPos 
                      ? 'bg-emerald-100 text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-300'
                      : 'bg-blue-100 text-blue-900 dark:bg-blue-900/40 dark:text-blue-300'
                  }`}>
                    {isSample ? 'Sample Order (Free)' : isNeedPlanning ? 'Need Planning' : (isQuote ? 'Quotation' : (isPos ? 'Retail Counter' : 'Standard Order'))}
                  </span>
                </div>
              </div>

              {/* Posting Date */}
              <div className="flex items-center justify-between sm:justify-start gap-2">
                <label className="sm:w-28 text-slate-500 font-medium shrink-0">Posting Date</label>
                <div className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                  {selectedOrder.postingDate
                    ? selectedOrder.postingDate.split('-').reverse().join('/')
                    : new Date(selectedOrder.createdAt).toLocaleDateString('en-GB')}
                </div>
              </div>

              {/* Delivery Date */}
              <div className="flex items-center justify-between sm:justify-start gap-2">
                <label className="sm:w-28 text-slate-500 font-medium shrink-0">Delivery Date</label>
                <div className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                  {selectedOrder.deliveryDate ? new Date(selectedOrder.deliveryDate).toLocaleDateString('en-GB') : 'Immediate Counter'}
                </div>
              </div>

              {/* Document Date */}
              <div className="flex items-center justify-between sm:justify-start gap-2">
                <label className="sm:w-28 text-slate-500 font-medium shrink-0">Document Date</label>
                <div className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                  {selectedOrder.documentDate
                    ? selectedOrder.documentDate.split('-').reverse().join('/')
                    : new Date(selectedOrder.createdAt).toLocaleDateString('en-GB')}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* ── SAP STUDIO TAB STRIP ── */}
        <div className="flex items-center gap-1 border-b border-slate-200 dark:border-slate-800 flex-wrap select-none pt-1">
          {[
            { id: 'contents', label: '📋 Contents (Line Items)', count: itemsList.length },
            { id: 'batch-cost', label: isSample ? '📊 Batch Cost Audit' : '📊 Batch Cost & Margin Audit', count: !isSample && batchCostAudit?.summary?.overallMarginPercent !== undefined ? `${batchCostAudit.summary.overallMarginPercent}%` : undefined },
            { id: 'logistics', label: '🚚 Logistics' },
            { id: 'accounting', label: '💳 Accounting' },
            { id: 'tax', label: '🏛️ Tax & GST Ledger' },
            { id: 'attachments', label: '📎 Attachments & Proof Photos', count: attachments.length },
            { id: 'pdf', label: '📄 Printable PDF' }
          ].filter(tab => !isSample || (tab.id !== 'accounting' && tab.id !== 'tax')).map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveStudioTab(tab.id)}
              className={`px-2.5 sm:px-3 lg:px-4 py-2 lg:py-2.5 text-[11px] lg:text-xs font-bold transition-all cursor-pointer rounded-t-xl -mb-[1px] flex items-center gap-1.5 whitespace-nowrap ${
                activeStudioTab === tab.id
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 border-t-2 border-x border-t-indigo-600 border-x-slate-200 dark:border-x-slate-800 shadow-xs'
                  : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                  activeStudioTab === tab.id 
                    ? 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-300' 
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}>
                  {tab.count}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* ── TAB 1: CONTENTS (Line Items Table with Batches & Feasibility - FULL DISPLAY) ── */}
        {activeStudioTab === 'contents' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs space-y-3 p-3 sm:p-4">
            
            {/* Grid Sub-Controls */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex flex-wrap items-center gap-2 sm:gap-4">
                <div className="flex items-center gap-1.5">
                  <span className="text-slate-500 font-bold">Item/Service Type:</span>
                  <span className="font-bold text-slate-800 dark:text-white bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded">Item</span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-slate-500 font-bold">Summary Type:</span>
                  <div className="inline-flex bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setContentsSummaryType('NONE')}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all cursor-pointer ${
                        contentsSummaryType === 'NONE'
                          ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      No Summary
                    </button>
                    <button
                      type="button"
                      onClick={() => setContentsSummaryType('CATEGORY')}
                      className={`px-2 py-0.5 rounded text-[11px] font-bold transition-all cursor-pointer ${
                        contentsSummaryType === 'CATEGORY'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                      }`}
                    >
                      Category Summary
                    </button>
                  </div>
                </div>
              </div>
              <div className="text-[11px] text-slate-500">
                Catalog Feasibility Verified • {itemsList.length} Rows Registered
              </div>
            </div>

            {/* Category-Wise Summary Card & Bifurcation Table */}
            {contentsSummaryType === 'CATEGORY' && (
              <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-2.5 shadow-xs">
                  <div className="text-xs font-black tracking-wide text-indigo-950 dark:text-indigo-300">
                    TOTAL MERCHANDISE ITEMS: <span className="text-indigo-600 dark:text-indigo-400 font-black">{categoryBifurcationData.totalVarieties} Varieties</span>
                  </div>
                  <div className="text-xs font-black tracking-wide text-slate-800 dark:text-white">
                    TOTAL QUANTITY DISPATCHED: <span className="text-emerald-600 dark:text-emerald-400 font-black">{categoryBifurcationData.totalQty} Units</span>
                  </div>
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-indigo-950 text-white uppercase font-bold text-[10px] tracking-wider">
                      <tr>
                        <th className="px-3 py-2.5 text-center w-12">#</th>
                        <th className="px-4 py-2.5">Product Category / Flavour Group</th>
                        <th className="px-4 py-2.5 text-center">Product Varieties</th>
                        <th className="px-4 py-2.5 text-right">Total Dispatched Qty</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium bg-white dark:bg-slate-900">
                      {categoryBifurcationData.bifurcationList.map((b, bIdx) => (
                        <tr key={bIdx} className={bIdx % 2 === 1 ? 'bg-slate-50/70 dark:bg-slate-800/30' : ''}>
                          <td className="px-3 py-2 text-center text-slate-400 font-mono font-bold">{bIdx + 1}</td>
                          <td className="px-4 py-2 font-bold text-slate-900 dark:text-white">{b.category}</td>
                          <td className="px-4 py-2 text-center text-slate-600 dark:text-slate-400">{b.varietyCount} {b.varietyCount === 1 ? 'Variety' : 'Varieties'}</td>
                          <td className="px-4 py-2 text-right font-mono font-black text-slate-900 dark:text-white">{b.totalQty} {b.uom}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot className="bg-slate-100 dark:bg-slate-950 font-bold border-t-2 border-slate-300 dark:border-slate-700">
                      <tr>
                        <td className="px-3 py-2.5 text-center font-black text-slate-900 dark:text-white">TOTAL</td>
                        <td className="px-4 py-2.5 text-indigo-700 dark:text-indigo-400 font-black">{categoryBifurcationData.totalCategories} Categories</td>
                        <td className="px-4 py-2.5 text-center text-indigo-700 dark:text-indigo-400 font-black">{categoryBifurcationData.totalVarieties} Varieties</td>
                        <td className="px-4 py-2.5 text-right font-mono font-black text-emerald-600 dark:text-emerald-400">{categoryBifurcationData.totalQty} Units</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )}

            {/* Mobile & Tablet Line Items Cards (< lg) */}
            <div className="lg:hidden space-y-2.5 text-xs">
              {itemsList.map((item, idx) => {
                const qty = Number(item.quantity) || 0;
                const rate = Number(item.unitPrice) || 0;
                const discPct = Number(item.discountPercent || (item.discount ? (item.discount / rate) * 100 : 0));
                const discAmt = (rate * (discPct / 100)) * qty;
                const lineTotal = Math.max(0, (rate * qty) - discAmt);
                const gstRateVal = Number(item.gstRate || 5);
                const taxCode = isInterState 
                  ? (gstRateVal === 18 ? 'IGST18 (18%)' : (gstRateVal === 12 ? 'IGST12 (12%)' : (gstRateVal === 28 ? 'IGST28 (28%)' : 'IGST5 (5%)')))
                  : (gstRateVal === 18 ? 'SCG18 (18%)' : (gstRateVal === 12 ? 'SCG12 (12%)' : (gstRateVal === 28 ? 'SCG28 (28%)' : 'SCG5 (5%)')));

                const isRM = Boolean(item.rawMaterialId || item.itemType === 'RAW_MATERIAL' || item.rawMaterial);
                const itemCode = isRM 
                  ? (item.rawMaterial?.code || (item.productCode && item.productCode !== 'ITEM' ? item.productCode : null) || 'RM')
                  : (item.product?.code || item.product?.systemCode || (item.productCode && item.productCode !== 'ITEM' ? item.productCode : null) || `BFD10${idx + 1}`);
                const itemName = item.productName || (isRM ? item.rawMaterial?.name : item.product?.name) || 'Item';
                const itemCat = isRM 
                  ? (item.rawMaterial?.category?.name || item.rawMaterial?.category || (item.isPackingCharge ? 'Packing Items' : 'Raw Material'))
                  : (item.product?.category?.name || 'Ice Cream');
                const itemSubcat = isRM 
                  ? (item.rawMaterial?.subcategory?.name || (item.isPackingCharge ? 'Packaging' : '-'))
                  : (item.product?.subcategory?.name || 'Standard');
                const itemUom = item.uomName || (isRM ? (item.rawMaterial?.unitId || 'kg') : (item.product?.unit?.name || 'pcs'));
                const costAuditItem = batchCostAudit?.items?.find(ci => 
                  (ci.orderItemId && ci.orderItemId === item.id) ||
                  (ci.productId && ci.productId === (item.productId || item.product?.id))
                );

                return (
                  <div key={item.id || idx} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-bold text-slate-400">#{idx + 1}</span>
                          <span className={`font-mono font-bold ${isRM ? "text-blue-600 dark:text-blue-400" : "text-amber-600 dark:text-amber-400"}`}>
                            {itemCode}
                          </span>
                          {isRM && (
                            <span className="text-[9.5px] px-1.5 py-0.2 rounded font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                              RM
                            </span>
                          )}
                          {item.isPackingCharge && (
                            <span className="text-[9.5px] px-1.5 py-0.2 rounded font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                              📦 Packing
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className="font-bold text-slate-900 dark:text-white break-words">{itemName}</span>
                          {!isRM && (
                            <button
                              type="button"
                              onClick={() => setPriceHistoryModalProduct({ id: item.productId || item.product?.id, name: itemName, code: itemCode })}
                              className="text-slate-400 hover:text-emerald-600 transition-colors cursor-pointer"
                              title="View Product Price History & BOM Cost Analysis"
                            >
                              <TrendingUp className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 flex flex-wrap gap-x-2">
                          <span>{itemCat} • {itemSubcat}</span>
                          {item.hsnCode && <span className="font-mono">HSN: {item.hsnCode}</span>}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        {isSample ? (
                          <span className="inline-block px-2 py-0.5 rounded-full bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300 font-bold text-[10px] border border-teal-200 dark:border-teal-800">
                            Free Sample
                          </span>
                        ) : (
                          <>
                            <div className="font-mono font-black text-emerald-600 dark:text-emerald-400 text-sm">
                              ₹{lineTotal.toFixed(2)}
                            </div>
                            <span className="inline-block mt-0.5 px-1.5 py-0.2 rounded bg-slate-200/70 dark:bg-slate-800 font-mono font-bold text-[10px] text-slate-600 dark:text-slate-400">
                              {taxCode}
                            </span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className={`grid ${isSample ? 'grid-cols-1' : 'grid-cols-3'} gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px]`}>
                      <div>
                        <span className="text-[10px] text-slate-400 block">Qty / UOM</span>
                        <span className="font-mono font-black text-slate-900 dark:text-white">{qty} {itemUom}</span>
                      </div>
                      {!isSample && (
                        <>
                          <div>
                            <span className="text-[10px] text-slate-400 block">Rate</span>
                            <span className="font-mono text-slate-700 dark:text-slate-300">₹{rate.toFixed(2)}</span>
                          </div>
                          <div>
                            <span className="text-[10px] text-slate-400 block">Disc %</span>
                            <span className="font-mono text-slate-500">{discPct > 0 ? `${discPct.toFixed(0)}%` : '0%'}</span>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-800 text-[10px]">
                      <div>
                        {item.batchNo ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-bold font-mono bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                            Batch: {item.batchNo}{item.expiryDate ? ` • Exp: ${new Date(item.expiryDate).toLocaleDateString('en-GB')}` : ''}
                          </span>
                        ) : isNeedPlanning ? (
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                            Scheduled for Production
                          </span>
                        ) : (
                          <span className="text-emerald-600 font-bold">✓ Direct Warehouse Stock</span>
                        )}
                      </div>
                      <div className="font-mono">
                        {costAuditItem && costAuditItem.hasCostData ? (
                          <span className="font-bold text-slate-700 dark:text-slate-300">
                            Cost: ₹{Number(costAuditItem.totalCost || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}{!isSample ? ` (${Number(costAuditItem.marginPercent || 0)}%)` : ''}
                          </span>
                        ) : (
                          <span className="text-slate-400">Standard BOM</span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              {itemsList.length > 0 && (() => {
                const summary = itemsList.reduce(
                  (acc, item) => {
                    const isRM = Boolean(item.rawMaterialId || item.itemType === 'RAW_MATERIAL' || item.rawMaterial);
                    const uom = item.uomName || (isRM ? (item.rawMaterial?.unitId || 'kg') : (item.product?.unit?.name || 'pcs'));
                    const qty = Number(item.quantity) || 0;
                    const rate = Number(item.unitPrice) || 0;
                    const discPct = Number(item.discountPercent || (item.discount ? (item.discount / (rate || 1)) * 100 : 0));
                    const discAmt = (rate * (discPct / 100)) * qty;
                    const lineTotal = Math.max(0, (rate * qty) - discAmt);
                    acc.qty += qty;
                    acc.rate += rate;
                    acc.lineTotal += lineTotal;
                    acc.byUom[uom] = (acc.byUom[uom] || 0) + qty;
                    return acc;
                  },
                  { qty: 0, rate: 0, lineTotal: 0, byUom: {} }
                );
                const uomEntries = Object.entries(summary.byUom);
                const fmtQty = (v) => Number(v.toFixed(3)).toString();
                const fmtMoney = (v) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                return (
                  <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100/90 dark:bg-slate-800/80 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                        Total ({itemsList.length} items)
                      </div>
                      <div className="font-mono font-black text-slate-900 dark:text-white mt-0.5">
                        Qty: {fmtQty(summary.qty)}
                        {uomEntries.length > 1 && (
                          <span className="ml-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                            ({uomEntries.map(([u, q]) => `${fmtQty(q)} ${u}`).join(' · ')})
                          </span>
                        )}
                      </div>
                    </div>
                    {!isSample && (
                      <div className="text-right font-mono">
                        <div className="text-[10.5px] text-slate-600 dark:text-slate-300">
                          Rate Total: <span className="font-bold">₹{fmtMoney(summary.rate)}</span>
                        </div>
                        <div className="text-sm font-black text-emerald-700 dark:text-emerald-400">
                          Line Total: ₹{fmtMoney(summary.lineTotal)}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>

            {/* Line Items Table (Desktop View) */}
            <div className="hidden lg:block w-full text-xs">
              <table className="w-full text-left table-auto">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase font-bold text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-3 text-center w-10">#</th>
                    <th className="px-3 py-3 w-28">System Code</th>
                    <th className="px-3 py-3">Product Name & Specifications</th>
                    <th className="px-3 py-3">Category & Base</th>
                    <th className="px-3 py-3 text-center">UOM</th>
                    <th className="px-3 py-3 text-right">Quantity</th>
                    {!isSample && (
                      <>
                        <th className="px-3 py-3 text-right">Rate (₹)</th>
                        <th className="px-3 py-3 text-right">Disc %</th>
                        <th className="px-3 py-3 text-right">Tax Code</th>
                        <th className="px-3 py-3 text-right">Line Total (₹)</th>
                      </>
                    )}
                    <th className="px-3 py-3 text-right">{isSample ? 'Batch Cost' : 'Proc. Cost / Margin'}</th>
                    <th className="px-3 py-3">Batch / Stock Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                  {itemsList.map((item, idx) => {
                    const qty = Number(item.quantity) || 0;
                    const rate = Number(item.unitPrice) || 0;
                    const discPct = Number(item.discountPercent || (item.discount ? (item.discount / rate) * 100 : 0));
                    const discAmt = (rate * (discPct / 100)) * qty;
                    const lineTotal = Math.max(0, (rate * qty) - discAmt);
                    const gstRateVal = Number(item.gstRate || 5);
                    const taxCode = isInterState 
                      ? (gstRateVal === 18 ? 'IGST18 (18%)' : (gstRateVal === 12 ? 'IGST12 (12%)' : (gstRateVal === 28 ? 'IGST28 (28%)' : 'IGST5 (5%)')))
                      : (gstRateVal === 18 ? 'SCG18 (18%)' : (gstRateVal === 12 ? 'SCG12 (12%)' : (gstRateVal === 28 ? 'SCG28 (28%)' : 'SCG5 (5%)')));

                    const isRM = Boolean(item.rawMaterialId || item.itemType === 'RAW_MATERIAL' || item.rawMaterial);
                    const itemCode = isRM 
                      ? (item.rawMaterial?.code || (item.productCode && item.productCode !== 'ITEM' ? item.productCode : null) || 'RM')
                      : (item.product?.code || item.product?.systemCode || (item.productCode && item.productCode !== 'ITEM' ? item.productCode : null) || `BFD10${idx + 1}`);
                    const itemName = item.productName || (isRM ? item.rawMaterial?.name : item.product?.name) || 'Item';
                    const itemCat = isRM 
                      ? (item.rawMaterial?.category?.name || item.rawMaterial?.category || (item.isPackingCharge ? 'Packing Items' : 'Raw Material'))
                      : (item.product?.category?.name || 'Ice Cream');
                    const itemSubcat = isRM 
                      ? (item.rawMaterial?.subcategory?.name || (item.isPackingCharge ? 'Packaging' : '-'))
                      : (item.product?.subcategory?.name || 'Standard');
                    const itemUom = item.uomName || (isRM ? (item.rawMaterial?.unitId || 'kg') : (item.product?.unit?.name || 'pcs'));

                    return (
                      <tr key={item.id || idx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30 transition-colors">
                        <td className="px-3 py-3 text-center text-slate-400 font-mono font-bold">{idx + 1}</td>
                        <td className="px-3 py-3 font-mono font-bold">
                          <span className={isRM ? "text-blue-600 dark:text-blue-400" : "text-amber-600 dark:text-amber-400"}>
                            {itemCode}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-slate-900 dark:text-white">
                              {itemName}
                            </span>
                            {isRM && (
                              <span className="text-[9.5px] px-1.5 py-0.2 rounded font-bold bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                                RM
                              </span>
                            )}
                            {item.isPackingCharge && (
                              <span className="text-[9.5px] px-1.5 py-0.2 rounded font-bold bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                                📦 Packing
                              </span>
                            )}
                            {!isRM && (
                              <button
                                type="button"
                                onClick={() => setPriceHistoryModalProduct({ id: item.productId || item.product?.id, name: itemName, code: itemCode })}
                                className="text-slate-400 hover:text-emerald-600 transition-colors cursor-pointer"
                                title="View Product Price History & BOM Cost Analysis"
                              >
                                <TrendingUp className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          {item.hsnCode && (
                            <span className="text-[10px] text-slate-400 font-mono">HSN: {item.hsnCode}</span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-slate-600 dark:text-slate-300">
                          <div>{itemCat}</div>
                          <span className="text-[10px] text-slate-400">{itemSubcat}</span>
                        </td>
                        <td className="px-3 py-3 text-center font-mono text-slate-500">
                          {itemUom}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-black text-slate-900 dark:text-white">
                          {qty}
                        </td>
                        {!isSample && (
                          <>
                            <td className="px-3 py-3 text-right font-mono text-slate-700 dark:text-slate-300">
                              ₹{rate.toFixed(2)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-slate-500">
                              {discPct > 0 ? `${discPct.toFixed(0)}%` : '0%'}
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-slate-600 dark:text-slate-400">
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-bold text-[10px]">
                                {taxCode}
                              </span>
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-black text-emerald-600 dark:text-emerald-400">
                              ₹{lineTotal.toFixed(2)}
                            </td>
                          </>
                        )}
                        <td className="px-3 py-3 text-right font-mono">
                          {(() => {
                            const costAuditItem = batchCostAudit?.items?.find(ci => 
                              (ci.orderItemId && ci.orderItemId === item.id) ||
                              (ci.productId && ci.productId === (item.productId || item.product?.id))
                            );
                            if (costAuditItem && costAuditItem.hasCostData) {
                              const mPct = Number(costAuditItem.marginPercent || 0);
                              return (
                                <div>
                                  <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                                    ₹{Number(costAuditItem.totalCost || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                  </div>
                                  {!isSample && (
                                    <span className={`inline-block px-1.5 py-0.2 rounded text-[9px] font-black ${
                                      mPct >= 30 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' :
                                      mPct >= 15 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' :
                                      'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                    }`}>
                                      {mPct}% margin
                                    </span>
                                  )}
                                </div>
                              );
                            }
                            return (
                              <span className="text-[10px] text-slate-400 font-normal">
                                Standard BOM
                              </span>
                            );
                          })()}
                        </td>
                        <td className="px-3 py-3">
                          {item.batchNo ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold font-mono bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                                Batch: {item.batchNo}
                              </span>
                              {item.expiryDate && (
                                <div className="text-[10px] text-slate-400 font-mono">
                                  Exp: {new Date(item.expiryDate).toLocaleDateString('en-GB')}
                                </div>
                              )}
                            </div>
                          ) : isNeedPlanning ? (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
                              Scheduled for Production
                            </span>
                          ) : (
                            <span className="text-[10px] text-emerald-600 font-bold">
                              ✓ Direct Warehouse Stock
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {itemsList.length > 0 && (() => {
                  const summary = itemsList.reduce(
                    (acc, item) => {
                      const isRM = Boolean(item.rawMaterialId || item.itemType === 'RAW_MATERIAL' || item.rawMaterial);
                      const uom = item.uomName || (isRM ? (item.rawMaterial?.unitId || 'kg') : (item.product?.unit?.name || 'pcs'));
                      const qty = Number(item.quantity) || 0;
                      const rate = Number(item.unitPrice) || 0;
                      const discPct = Number(item.discountPercent || (item.discount ? (item.discount / (rate || 1)) * 100 : 0));
                      const discAmt = (rate * (discPct / 100)) * qty;
                      const lineTotal = Math.max(0, (rate * qty) - discAmt);
                      const costAuditItem = batchCostAudit?.items?.find(ci =>
                        (ci.orderItemId && ci.orderItemId === item.id) ||
                        (ci.productId && ci.productId === (item.productId || item.product?.id))
                      );
                      acc.qty += qty;
                      acc.rate += rate;
                      acc.lineTotal += lineTotal;
                      acc.byUom[uom] = (acc.byUom[uom] || 0) + qty;
                      if (costAuditItem && costAuditItem.hasCostData) {
                        acc.cost += Number(costAuditItem.totalCost || 0);
                        acc.hasCost = true;
                      }
                      return acc;
                    },
                    { qty: 0, rate: 0, lineTotal: 0, cost: 0, hasCost: false, byUom: {} }
                  );
                  const uomEntries = Object.entries(summary.byUom);
                  const fmtQty = (v) => Number(v.toFixed(3)).toString();
                  const fmtMoney = (v) => Number(v || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                  return (
                    <tfoot className="bg-slate-50 dark:bg-slate-950 border-t-2 border-slate-300 dark:border-slate-700">
                      <tr className="font-black text-slate-900 dark:text-white">
                        <td colSpan={5} className="px-3 py-3 text-right uppercase text-[10.5px] tracking-wider text-slate-600 dark:text-slate-300">
                          Total ({itemsList.length} Items)
                        </td>
                        <td className="px-3 py-3 text-right font-mono align-top">
                          <div className="font-black text-slate-900 dark:text-white">{fmtQty(summary.qty)}</div>
                          {uomEntries.length > 0 && (
                            <div className="text-[9.5px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {uomEntries.map(([u, q]) => `${fmtQty(q)} ${u}`).join(' · ')}
                            </div>
                          )}
                        </td>
                        {!isSample && (
                          <>
                            <td className="px-3 py-3 text-right font-mono text-slate-800 dark:text-slate-200 align-top">
                              ₹{fmtMoney(summary.rate)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono text-slate-400 align-top">—</td>
                            <td className="px-3 py-3 text-right font-mono text-slate-400 align-top">—</td>
                            <td className="px-3 py-3 text-right font-mono font-black text-emerald-600 dark:text-emerald-400 align-top">
                              ₹{fmtMoney(summary.lineTotal)}
                            </td>
                          </>
                        )}
                        <td className="px-3 py-3 text-right font-mono text-slate-700 dark:text-slate-300 align-top">
                          {summary.hasCost ? `₹${fmtMoney(summary.cost)}` : '—'}
                        </td>
                        <td className="px-3 py-3" />
                      </tr>
                    </tfoot>
                  );
                })()}
              </table>
            </div>
          </div>
        )}

        {/* ── TAB: BATCH PROCUREMENT COST & GROSS MARGIN AUDIT ── */}
        {activeStudioTab === 'batch-cost' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs space-y-4 p-3.5 sm:p-5">
            {/* Header banner */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-start sm:items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <TrendingUp className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-black text-sm text-slate-900 dark:text-white uppercase tracking-tight">
                    {isSample ? 'Sample Dispatch Batch Cost Audit' : 'Batch Procurement Cost & Gross Margin Audit'}
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Line costs are calculated from allocated inventory batches and the landed purchase rate paid on original Raw Material Purchase Orders (PO).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={async () => {
                  try {
                    setLoadingCostAudit(true);
                    const res = await api.get(`/orders/${orderIdParam}/batch-cost-audit`);
                    setBatchCostAudit(res.data);
                  } finally {
                    setLoadingCostAudit(false);
                  }
                }}
                className="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingCostAudit ? 'animate-spin' : ''}`} />
                <span>Refresh Audit</span>
              </button>
            </div>

            {/* KPI Cards */}
            <div className={`grid grid-cols-1 sm:grid-cols-2 ${isSample ? 'lg:grid-cols-2' : 'lg:grid-cols-4'} gap-3`}>
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {isSample ? 'Sample Billing Value' : 'Total Billed Revenue'}
                </span>
                <div className={`text-lg sm:text-xl font-black mt-1 font-mono break-all ${isSample ? 'text-teal-600 dark:text-teal-400' : 'text-slate-900 dark:text-white'}`}>
                  {isSample
                    ? 'Free Sample (₹0.00)'
                    : `₹${Number(batchCostAudit?.summary?.totalRevenue || selectedOrder.grandTotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                </div>
                <span className="text-[10px] text-slate-500 mt-0.5 block">{itemsList.length} Order line items</span>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50">
                <span className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">Batch Procurement Cost (PO)</span>
                <div className="text-lg sm:text-xl font-black text-amber-800 dark:text-amber-300 mt-1 font-mono break-all">
                  ₹{Number(batchCostAudit?.summary?.totalLandedCost || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                <span className="text-[10px] text-amber-600 dark:text-amber-500 mt-0.5 block">Allocated batches & PO rates</span>
              </div>

              {!isSample && (
                <>
                  <div className="p-3.5 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Realized Gross Profit</span>
                    <div className="text-lg sm:text-xl font-black text-emerald-800 dark:text-emerald-300 mt-1 font-mono break-all">
                      ₹{Number(batchCostAudit?.summary?.grossProfit || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </div>
                    <span className="text-[10px] text-emerald-600 dark:text-emerald-500 mt-0.5 block">Revenue - Landed PO Batch Cost</span>
                  </div>

                  <div className="p-3.5 rounded-xl bg-indigo-50/50 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900/50">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-700 dark:text-indigo-400">Overall Gross Margin %</span>
                    <div className="text-lg sm:text-xl font-black text-indigo-800 dark:text-indigo-300 mt-1 font-mono">
                      {batchCostAudit?.summary?.overallMarginPercent !== undefined ? `${batchCostAudit.summary.overallMarginPercent}%` : '—'}
                    </div>
                    <span className="text-[10px] text-indigo-600 dark:text-indigo-500 mt-0.5 block">Target margin &ge; 25%</span>
                  </div>
                </>
              )}
            </div>

            {/* Mobile & Tablet Batch Cost Cards (< lg) */}
            <div className="lg:hidden space-y-2.5 text-xs">
              {(batchCostAudit?.items || []).map((auditItem, aIdx) => {
                const mPct = Number(auditItem.marginPercent || 0);
                const batches = auditItem.allocatedBatches || [];
                return (
                  <div key={auditItem.orderItemId || aIdx} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-900 dark:text-white break-words">
                          #{aIdx + 1} {auditItem.productName}
                        </div>
                        <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">{auditItem.productCode}</span>
                      </div>
                      {!isSample && (
                        <span className={`px-2 py-0.5 rounded-full font-black text-[10px] shrink-0 ${
                          mPct >= 30 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' :
                          mPct >= 15 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' :
                          'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                        }`}>
                          {mPct}% Margin
                        </span>
                      )}
                    </div>

                    <div className={`grid ${isSample ? 'grid-cols-2' : 'grid-cols-2 sm:grid-cols-3'} gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800 text-[11px]`}>
                      <div>
                        <span className="text-[10px] text-slate-400 block">{isSample ? 'Sample Qty' : 'Sold Qty / Rate'}</span>
                        <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                          {isSample ? auditItem.quantity : `${auditItem.quantity} × ₹${Number(auditItem.sellingRate || 0).toFixed(2)}`}
                        </span>
                      </div>
                      {!isSample && (
                        <div>
                          <span className="text-[10px] text-slate-400 block">Line Revenue</span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white">₹{Number(auditItem.lineRevenue || 0).toFixed(2)}</span>
                        </div>
                      )}
                      <div>
                        <span className="text-[10px] text-slate-400 block">Landed Cost (Unit: ₹{Number(auditItem.unitCost || 0).toFixed(2)})</span>
                        <span className="font-mono font-bold text-amber-700 dark:text-amber-400">₹{Number(auditItem.totalCost || 0).toFixed(2)}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                      {!isSample ? (
                        <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                          Gross Profit: ₹{Number(auditItem.grossProfit || 0).toFixed(2)}
                        </span>
                      ) : (
                        <span className="font-bold text-teal-600 dark:text-teal-400">Free Sample (No Charge)</span>
                      )}
                      <button
                        type="button"
                        onClick={() => setPriceHistoryModalProduct({ id: auditItem.productId, name: auditItem.productName, code: auditItem.productCode })}
                        className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer"
                      >
                        <TrendingUp className="w-3 h-3" />
                        <span>Price History</span>
                      </button>
                    </div>

                    {batches.length > 0 ? (
                      <div className="space-y-1 pt-1">
                        {batches.map((b, bIdx) => (
                          <div key={bIdx} className="text-[10px] bg-white dark:bg-slate-900 p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-1 font-mono">
                            <span className="font-bold text-amber-700 dark:text-amber-400">Batch: {b.batchNo} (Qty: {b.quantity})</span>
                            <span className="text-slate-500">PO: <strong className="text-slate-700 dark:text-slate-300">{b.poNo || 'Direct Stock'}</strong> • {b.supplierName || 'Primary Supplier'}</span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-[10px] text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-2 py-1 rounded font-medium inline-block">
                        BOM Standard Avg (Pending Allocation)
                      </div>
                    )}
                  </div>
                );
              })}
              {(!batchCostAudit?.items || batchCostAudit.items.length === 0) && (
                <div className="py-8 text-center text-slate-400 border border-slate-200 dark:border-slate-800 rounded-xl">
                  No batch cost items available for this order.
                </div>
              )}
            </div>

            {/* Detailed Table (Desktop View) */}
            <div className="hidden lg:block border border-slate-200 dark:border-slate-800 rounded-xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 uppercase font-bold text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2.5 w-10 text-center">#</th>
                    <th className="px-3 py-2.5">Item & System Code</th>
                    <th className="px-3 py-2.5 text-right">{isSample ? 'Sample Qty' : 'Sold Qty'}</th>
                    {!isSample && (
                      <>
                        <th className="px-3 py-2.5 text-right">Selling Rate</th>
                        <th className="px-3 py-2.5 text-right">Line Revenue</th>
                      </>
                    )}
                    <th className="px-3 py-2.5">Allocated Batch / Source PO</th>
                    <th className="px-3 py-2.5 text-right">PO Unit Cost</th>
                    <th className="px-3 py-2.5 text-right">Total Landed Cost</th>
                    {!isSample && (
                      <>
                        <th className="px-3 py-2.5 text-right">Gross Profit</th>
                        <th className="px-3 py-2.5 text-center">Margin %</th>
                      </>
                    )}
                    <th className="px-3 py-2.5 text-center">Price History</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-medium">
                  {(batchCostAudit?.items || []).map((auditItem, aIdx) => {
                    const mPct = Number(auditItem.marginPercent || 0);
                    const batches = auditItem.allocatedBatches || [];
                    return (
                      <tr key={auditItem.orderItemId || aIdx} className="hover:bg-slate-50/50 dark:hover:bg-slate-800/30">
                        <td className="px-3 py-3 text-center text-slate-400 font-mono">{aIdx + 1}</td>
                        <td className="px-3 py-3">
                          <div className="font-bold text-slate-900 dark:text-white">{auditItem.productName}</div>
                          <span className="font-mono text-[10px] text-indigo-600 dark:text-indigo-400">{auditItem.productCode}</span>
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-slate-900 dark:text-white">
                          {auditItem.quantity}
                        </td>
                        {!isSample && (
                          <>
                            <td className="px-3 py-3 text-right font-mono text-slate-700 dark:text-slate-300">
                              ₹{Number(auditItem.sellingRate || 0).toFixed(2)}
                            </td>
                            <td className="px-3 py-3 text-right font-mono font-bold text-slate-900 dark:text-white">
                              ₹{Number(auditItem.lineRevenue || 0).toFixed(2)}
                            </td>
                          </>
                        )}
                        <td className="px-3 py-3">
                          {batches.length > 0 ? (
                            <div className="space-y-1">
                              {batches.map((b, bIdx) => (
                                <div key={bIdx} className="text-[10px] bg-slate-50 dark:bg-slate-800/60 p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 space-y-0.5">
                                  <div className="flex items-center justify-between font-mono font-bold text-amber-700 dark:text-amber-400">
                                    <span>Batch: {b.batchNo}</span>
                                    <span>Qty: {b.quantity}</span>
                                  </div>
                                  <div className="text-slate-500 flex items-center justify-between text-[9.5px]">
                                    <span>PO: <strong className="text-slate-700 dark:text-slate-300">{b.poNo || 'Direct Stock'}</strong></span>
                                    <span>{b.supplierName || 'Primary Supplier'}</span>
                                  </div>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[10px] text-amber-600 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 rounded font-medium">
                              BOM Standard Avg (Pending Allocation)
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-right font-mono text-slate-700 dark:text-slate-300">
                          ₹{Number(auditItem.unitCost || 0).toFixed(2)}
                        </td>
                        <td className="px-3 py-3 text-right font-mono font-bold text-amber-700 dark:text-amber-400">
                          ₹{Number(auditItem.totalCost || 0).toFixed(2)}
                        </td>
                        {!isSample && (
                          <>
                            <td className="px-3 py-3 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                              ₹{Number(auditItem.grossProfit || 0).toFixed(2)}
                            </td>
                            <td className="px-3 py-3 text-center">
                              <span className={`px-2 py-0.5 rounded-full font-black text-[10px] ${
                                mPct >= 30 ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' :
                                mPct >= 15 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' :
                                'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              }`}>
                                {mPct}%
                              </span>
                            </td>
                          </>
                        )}
                        <td className="px-3 py-3 text-center">
                          <button
                            type="button"
                            onClick={() => setPriceHistoryModalProduct({ id: auditItem.productId, name: auditItem.productName, code: auditItem.productCode })}
                            className="px-2 py-1 bg-indigo-50 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 rounded-lg text-[10px] font-bold transition flex items-center gap-1 mx-auto cursor-pointer"
                          >
                            <TrendingUp className="w-3 h-3" />
                            <span>History</span>
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {(!batchCostAudit?.items || batchCostAudit.items.length === 0) && (
                    <tr>
                      <td colSpan={isSample ? 7 : 11} className="py-8 text-center text-slate-400">
                        No batch cost items available for this order.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {/* Note info box */}
            <div className="p-3 bg-indigo-50/50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800 rounded-xl text-xs text-indigo-900 dark:text-indigo-300 flex items-start gap-2.5">
              <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold">Real-time Batch Cost Accounting:</span>
                <span className="ml-1 text-[11px] text-slate-600 dark:text-slate-300">
                  When inventory batches are allocated during production dispatch, the system looks up the purchase rates registered in the source Purchase Order (PO). Gross profit margin reflects actual procurement spend.
                </span>
              </div>
            </div>
          </div>
        )}

        {/* ── TAB 2: LOGISTICS (Destination, Addresses & Transport) ── */}
        {activeStudioTab === 'logistics' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5 shadow-xs text-xs space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
              
              {/* Destination & Delivery Addresses */}
              <div className="space-y-3">
                <div className="font-extrabold text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-slate-800 pb-1.5 text-xs flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-indigo-500" />
                  <span>Destination & Delivery Addresses</span>
                </div>
                <div>
                  <label className="block text-slate-500 font-bold mb-1">Ship-To Address</label>
                  <textarea
                    rows={4}
                    disabled={!isEditing}
                    value={editForm.shipToAddress}
                    onChange={(e) => setEditForm(prev => ({ ...prev, shipToAddress: e.target.value }))}
                    placeholder="Enter complete shipping destination address..."
                    className="w-full p-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 font-medium disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 font-bold mb-1">Bill-To Address</label>
                  <textarea
                    rows={4}
                    disabled={!isEditing}
                    value={editForm.billToAddress}
                    onChange={(e) => setEditForm(prev => ({ ...prev, billToAddress: e.target.value }))}
                    placeholder="Enter customer billing address..."
                    className="w-full p-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 font-medium disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  />
                </div>
              </div>

              {/* Transport & Dispatch Logistics */}
              <div className="space-y-3">
                <div className="font-extrabold text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-slate-800 pb-1.5 text-xs flex items-center gap-2">
                  <Truck className="w-4 h-4 text-emerald-500" />
                  <span>Transport & Dispatch Logistics</span>
                </div>
                
                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Shipping Method</label>
                  <SearchableSelect
                    disabled={!isEditing}
                    value={editForm.shippingMethod}
                    onChange={(e) => setEditForm(prev => ({ ...prev, shippingMethod: e.target.value }))}
                    className="w-full sm:flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none font-semibold disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  >
                    <option value="Road Transport">Road Transport</option>
                    <option value="Rail Cargo">Rail Cargo</option>
                    <option value="Air Cargo">Air Cargo</option>
                    <option value="Express Courier">Express Courier</option>
                    <option value="Customer Self-Pickup">Customer Self-Pickup</option>
                  </SearchableSelect>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Transporter Name</label>
                  <input
                    type="text"
                    disabled={!isEditing}
                    value={editForm.transporterName}
                    onChange={(e) => setEditForm(prev => ({ ...prev, transporterName: e.target.value }))}
                    placeholder="Carrier or Agency name..."
                    className="w-full sm:flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Vehicle No</label>
                  <input
                    type="text"
                    disabled={!isEditing}
                    value={editForm.vehicleNo}
                    onChange={(e) => setEditForm(prev => ({ ...prev, vehicleNo: e.target.value }))}
                    placeholder="e.g. TN-01-AB-1234"
                    className="w-full sm:flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono uppercase outline-none disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Docket / LR Number</label>
                  <input
                    type="text"
                    disabled={!isEditing}
                    value={editForm.lrNo}
                    onChange={(e) => setEditForm(prev => ({ ...prev, lrNo: e.target.value }))}
                    placeholder="LR-000000"
                    className="w-full sm:flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono outline-none disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">e-Way Bill No.</label>
                  <input
                    type="text"
                    disabled={!isEditing}
                    value={editForm.ewayBillNo}
                    onChange={(e) => setEditForm(prev => ({ ...prev, ewayBillNo: e.target.value }))}
                    placeholder="12-digit e-way bill number"
                    className="w-full sm:flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono outline-none disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">e-Way Bill Date</label>
                  <input
                    type="date"
                    disabled={!isEditing}
                    value={editForm.ewayBillDate}
                    onChange={(e) => setEditForm(prev => ({ ...prev, ewayBillDate: e.target.value }))}
                    className="w-full sm:flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono outline-none disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  />
                </div>
              </div>
            </div>

            {/* Save Logistics Button - ONLY visible when editing */}
            {isEditing && (
              <div className="pt-2 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    resetEditForm(selectedOrder);
                    setIsEditing(false);
                  }}
                  className="text-xs font-bold h-9 px-4 rounded-xl cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={handleSaveOrderUpdates}
                  disabled={isSaving}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs h-9 px-4 rounded-xl cursor-pointer"
                >
                  {isSaving ? 'Saving...' : 'Save Logistics Updates'}
                </Button>
              </div>
            )}
          </div>
        )}

        {/* ── TAB 3: ACCOUNTING & BP FINANCIALS ── */}
        {activeStudioTab === 'accounting' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5 shadow-xs text-xs space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
              
              {/* Payment Terms & Settlement */}
              <div className="space-y-3">
                <div className="font-extrabold text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-slate-800 pb-1.5 text-xs flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-emerald-500" />
                  <span>Payment Terms & Settlement</span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Payment Terms</label>
                  <SearchableSelect
                    disabled={!isEditing}
                    value={editForm.paymentTerms}
                    onChange={(e) => setEditForm(prev => ({ ...prev, paymentTerms: e.target.value }))}
                    className="w-full sm:flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none font-semibold disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  >
                    <option value="Not Paid">Not Paid</option>
                    <option value="Immediate Cash">Immediate Cash</option>
                    <option value="Net 15">Net 15 Days</option>
                    <option value="Net 30">Net 30 Days</option>
                    <option value="Advance Received">Advance Received</option>
                  </SearchableSelect>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Payment Mode</label>
                  <SearchableSelect
                    disabled={!isEditing}
                    value={editForm.paymentMethod}
                    onChange={(e) => setEditForm(prev => ({ ...prev, paymentMethod: e.target.value }))}
                    className="w-full sm:flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none font-semibold disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  >
                    <option value="Bank Transfer / NEFT">Bank Transfer / NEFT</option>
                    <option value="Cash">Cash</option>
                    <option value="UPI / QR">UPI / QR</option>
                    <option value="Credit / Debit Card">Credit / Debit Card</option>
                    <option value="Cheque">Cheque</option>
                  </SearchableSelect>
                </div>

                {/* Dynamic Bank Account Details */}
                {editForm.paymentMethod.includes('Bank') && (
                  <div className="p-3 bg-indigo-50/60 dark:bg-indigo-950/20 border border-indigo-200 dark:border-indigo-900 rounded-xl space-y-2 mt-2">
                    <div className="text-xs font-bold text-indigo-900 dark:text-indigo-300 flex flex-wrap items-center justify-between gap-1">
                      <span className="flex items-center gap-1.5">
                        <Building2 className="w-3.5 h-3.5" />
                        <span>Bank Account Details</span>
                      </span>
                      <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-normal">Editable & Saved in Database</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">Bank Name</label>
                        <input
                          type="text"
                          disabled={!isEditing}
                          value={paymentDetails.bankName}
                          onChange={(e) => setPaymentDetails(prev => ({ ...prev, bankName: e.target.value }))}
                          placeholder="e.g. State Bank of India"
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">Account Number</label>
                        <input
                          type="text"
                          disabled={!isEditing}
                          value={paymentDetails.accountNo}
                          onChange={(e) => setPaymentDetails(prev => ({ ...prev, accountNo: e.target.value }))}
                          placeholder="e.g. 123456789012"
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">IFSC Code</label>
                        <input
                          type="text"
                          disabled={!isEditing}
                          value={paymentDetails.ifsc}
                          onChange={(e) => setPaymentDetails(prev => ({ ...prev, ifsc: e.target.value.toUpperCase() }))}
                          placeholder="e.g. SBIN0001234"
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono uppercase outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">Branch</label>
                        <input
                          type="text"
                          disabled={!isEditing}
                          value={paymentDetails.branch}
                          onChange={(e) => setPaymentDetails(prev => ({ ...prev, branch: e.target.value }))}
                          placeholder="e.g. Salem Main Branch"
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">Transaction / UTR Reference No</label>
                      <input
                        type="text"
                        disabled={!isEditing}
                        value={paymentDetails.transactionRef}
                        onChange={(e) => setPaymentDetails(prev => ({ ...prev, transactionRef: e.target.value }))}
                        placeholder="e.g. UTR-9821893821"
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                      />
                    </div>
                  </div>
                )}

                {/* Dynamic UPI / QR Details */}
                {editForm.paymentMethod.includes('UPI') && (
                  <div className="p-3 bg-purple-50/60 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-900 rounded-xl space-y-2 mt-2">
                    <div className="text-xs font-bold text-purple-900 dark:text-purple-300 flex flex-wrap items-center justify-between gap-1">
                      <span className="flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>UPI / QR Details</span>
                      </span>
                      <span className="text-[10px] text-purple-600 dark:text-purple-400 font-normal">Editable & Saved in Database</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">UPI ID (VPA)</label>
                        <input
                          type="text"
                          disabled={!isEditing}
                          value={paymentDetails.upiId}
                          onChange={(e) => setPaymentDetails(prev => ({ ...prev, upiId: e.target.value }))}
                          placeholder="e.g. business@okaxis"
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">Registered Mobile No</label>
                        <input
                          type="text"
                          disabled={!isEditing}
                          value={paymentDetails.mobileNo}
                          onChange={(e) => setPaymentDetails(prev => ({ ...prev, mobileNo: e.target.value }))}
                          placeholder="e.g. 9940454154"
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">UPI Transaction ID / Ref No</label>
                      <input
                        type="text"
                        disabled={!isEditing}
                        value={paymentDetails.utrRef}
                        onChange={(e) => setPaymentDetails(prev => ({ ...prev, utrRef: e.target.value }))}
                        placeholder="e.g. UPI-20261014-9988"
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                      />
                    </div>
                  </div>
                )}

                {/* Dynamic Cash Details */}
                {editForm.paymentMethod === 'Cash' && (
                  <div className="p-3 bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 rounded-xl space-y-2 mt-2">
                    <div className="text-xs font-bold text-emerald-900 dark:text-emerald-300 flex flex-wrap items-center justify-between gap-1">
                      <span className="flex items-center gap-1.5">
                        <Banknote className="w-3.5 h-3.5" />
                        <span>Cash Counter Settlement</span>
                      </span>
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-normal">Editable & Saved in Database</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">Cash Received (₹)</label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          disabled={!isEditing}
                          value={paymentDetails.cashReceived || editForm.amountPaid}
                          onChange={(e) => {
                            const val = parseFloat(e.target.value) || 0;
                            setPaymentDetails(prev => ({ ...prev, cashReceived: val }));
                            setEditForm(prev => ({ ...prev, amountPaid: val }));
                          }}
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono font-bold text-right outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">Cashier Notes</label>
                        <input
                          type="text"
                          disabled={!isEditing}
                          value={paymentDetails.cashierNote}
                          onChange={(e) => setPaymentDetails(prev => ({ ...prev, cashierNote: e.target.value }))}
                          placeholder="e.g. Counter 1 / Handed over to accounts"
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Dynamic Card Details */}
                {editForm.paymentMethod.includes('Card') && (
                  <div className="p-3 bg-amber-50/60 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 rounded-xl space-y-2 mt-2">
                    <div className="text-xs font-bold text-amber-900 dark:text-amber-300 flex flex-wrap items-center justify-between gap-1">
                      <span className="flex items-center gap-1.5">
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>Card Account & Terminal Details</span>
                      </span>
                      <span className="text-[10px] text-amber-600 dark:text-amber-400 font-normal">Editable & Saved in Database</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">Card Account / Last 4 Digits</label>
                        <input
                          type="text"
                          maxLength={19}
                          disabled={!isEditing}
                          value={paymentDetails.cardLast4}
                          onChange={(e) => setPaymentDetails(prev => ({ ...prev, cardLast4: e.target.value }))}
                          placeholder="e.g. 4589"
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">Card Network</label>
                        <SearchableSelect
                          disabled={!isEditing}
                          value={paymentDetails.cardNetwork}
                          onChange={(e) => setPaymentDetails(prev => ({ ...prev, cardNetwork: e.target.value }))}
                          className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                        >
                          <option value="Visa">Visa</option>
                          <option value="MasterCard">MasterCard</option>
                          <option value="RuPay">RuPay</option>
                          <option value="American Express">American Express</option>
                          <option value="Maestro">Maestro</option>
                        </SearchableSelect>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10.5px] text-slate-500 font-medium mb-0.5">POS Terminal / Auth Code</label>
                      <input
                        type="text"
                        disabled={!isEditing}
                        value={paymentDetails.terminalCode}
                        onChange={(e) => setPaymentDetails(prev => ({ ...prev, terminalCode: e.target.value }))}
                        placeholder="e.g. AUTH-992211"
                        className="w-full h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono outline-none disabled:bg-slate-100/60 dark:disabled:bg-slate-900"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Payment Status</label>
                  <div className="w-full sm:flex-1 min-w-0">
                    <SearchableSelect
                      disabled={!isEditing || isPaidLocked}
                      value={isPaidLocked ? 'PAID' : editForm.paymentStatus}
                      onChange={(e) => {
                        if (isPaidLocked) return;
                        setEditForm(prev => ({ ...prev, paymentStatus: e.target.value }));
                      }}
                      className="w-full h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none font-bold text-emerald-600 disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-emerald-700 dark:disabled:text-emerald-400"
                    >
                      <option value="PAID">PAID</option>
                      {!isPaidLocked && <option value="PARTIAL">PARTIAL</option>}
                      {!isPaidLocked && <option value="PENDING">PENDING</option>}
                    </SearchableSelect>
                    {isPaidLocked && (
                      <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1 mt-1">
                        <Lock className="w-3 h-3" /> Locked permanently as PAID (cannot revert to Unpaid)
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Advance Received (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min={isPaidLocked ? Number(selectedOrder.amountPaid || 0) : 0}
                    disabled={!isEditing || isPaidLocked}
                    value={editForm.amountPaid}
                    onChange={(e) => {
                      if (isPaidLocked) return;
                      setEditForm(prev => ({ ...prev, amountPaid: parseFloat(e.target.value) || 0 }));
                    }}
                    className="w-full sm:w-48 h-9 px-3 font-mono font-bold text-right rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  />
                </div>

                <div className="flex items-center justify-between sm:justify-start pt-1 border-t border-slate-100 dark:border-slate-800 gap-2">
                  <label className="sm:w-36 text-slate-700 dark:text-slate-300 font-black shrink-0">Balance Due</label>
                  <div className="font-mono font-black text-emerald-600 text-base">
                    ₹{balanceDueVal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </div>
                </div>
              </div>

              {/* Financial Records */}
              <div className="space-y-3">
                <div className="font-extrabold text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-slate-800 pb-1.5 text-xs flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-indigo-500" />
                  <span>Financial Records</span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Journal Remark</label>
                  <input
                    type="text"
                    readOnly
                    value={`Sales Order - ${clientCustName}`}
                    className="w-full sm:flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-600 dark:text-slate-400 font-medium outline-none"
                  />
                </div>

                <div className="flex items-center justify-between sm:justify-start gap-2">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Document Total</label>
                  <div className="font-mono font-black text-slate-900 dark:text-white text-sm">
                    ₹{grandTotalVal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                  </div>
                </div>

                {/* Editable Terms & Conditions */}
                <div className="space-y-1.5 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <div className="font-extrabold text-slate-800 dark:text-slate-200 text-xs flex flex-wrap items-center justify-between gap-1">
                    <span className="flex items-center gap-1.5">
                      <FileText className="w-3.5 h-3.5 text-indigo-500" />
                      <span>Terms & Conditions</span>
                    </span>
                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                      Saved per order & printed on PDF
                    </span>
                  </div>
                  <textarea
                    rows={5}
                    disabled={!isEditing}
                    value={orderTerms}
                    onChange={(e) => setOrderTerms(e.target.value)}
                    placeholder="Enter custom terms and conditions to print on this order's PDF..."
                    className="w-full p-2.5 text-xs font-sans rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none leading-relaxed disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  />
                  <div className="text-[10px] text-slate-400 dark:text-slate-500 italic">
                    * Any edits here are saved into the database for this order and will print directly in the Terms & Conditions section of the PDF.
                  </div>
                </div>
              </div>
            </div>

            {/* Save Accounting Button - ONLY visible when editing */}
            {isEditing && (
              <div className="pt-2 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    resetEditForm(selectedOrder);
                    setIsEditing(false);
                  }}
                  className="text-xs font-bold h-9 px-4 rounded-xl cursor-pointer"
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  onClick={handleSaveOrderUpdates}
                  disabled={isSaving}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs h-9 px-4 rounded-xl cursor-pointer"
                >
                  {isSaving ? 'Saving...' : 'Save Accounting Updates'}
                </Button>
              </div>
            )}
          </div>
        )}

        {/* ── TAB 4: TAX & GST LEDGER ── */}
        {activeStudioTab === 'tax' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5 shadow-xs text-xs space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
              
              {/* GST Intelligence */}
              <div className="space-y-3 p-3 sm:p-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-950/30">
                <div className="font-extrabold text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-slate-800 pb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                  <span>GST Treatment & Supply State</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-300 font-black">
                    Intelligent Detection
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Customer GSTIN</label>
                  <input
                    type="text"
                    disabled={!isEditing}
                    value={editForm.taxRegNo}
                    onChange={(e) => setEditForm(prev => ({ ...prev, taxRegNo: e.target.value.toUpperCase() }))}
                    placeholder="33AAAAA0000A1Z5"
                    className="w-full sm:flex-1 min-w-0 h-9 px-3 font-mono font-bold uppercase rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  />
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-0">
                  <label className="sm:w-36 text-slate-500 font-bold shrink-0">Place of Supply</label>
                  <SearchableSelect
                    disabled={!isEditing}
                    value={editForm.placeOfSupply}
                    onChange={(e) => setEditForm(prev => ({ ...prev, placeOfSupply: e.target.value }))}
                    className="w-full sm:flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none font-semibold disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                  >
                    {getIndianStates().map(st => (
                      <option key={st.code} value={st.code}>
                        {st.code} - {st.name}
                      </option>
                    ))}
                  </SearchableSelect>
                </div>

                <div className="p-3 bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 rounded-xl text-blue-900 dark:text-blue-300">
                  <div className="font-bold flex items-center gap-1.5">
                    <span>{isInterState ? '🌐 Inter-State Supply (IGST Applied)' : '🏛️ Intra-State Supply (CGST + SGST Applied)'}</span>
                  </div>
                  <div className="text-[11px] opacity-85 mt-1">
                    Seller: Tamil Nadu (33) ➔ Buyer Place of Supply: State ({editForm.placeOfSupply || '33'})
                  </div>
                </div>
              </div>

              {/* Charges & Tax Ledger */}
              <div className="space-y-3 p-3 sm:p-4 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-950/30">
                <div className="font-extrabold text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-slate-800 pb-1.5">
                  Charges & Tax Ledger
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-500 font-bold mb-1 truncate" title={freightRateLabel}>{freightRateLabel} (₹)</label>
                    <input
                      type="text"
                      readOnly
                      value={`₹${freightVal.toFixed(2)}`}
                      className="w-full h-8 px-2.5 text-right font-mono font-bold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 font-bold mb-1 truncate" title={loadingRateLabel}>{loadingRateLabel} (₹)</label>
                    <input
                      type="text"
                      readOnly
                      value={`₹${loadingVal.toFixed(2)}`}
                      className="w-full h-8 px-2.5 text-right font-mono font-bold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 font-bold mb-1 truncate" title={packingRateLabel}>{packingRateLabel} (₹)</label>
                    <input
                      type="text"
                      readOnly
                      value={`₹${packingVal.toFixed(2)}`}
                      className="w-full h-8 px-2.5 text-right font-mono font-bold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 font-bold mb-1 truncate" title={otherRateLabel}>{otherRateLabel} (₹)</label>
                    <input
                      type="text"
                      readOnly
                      value={`₹${otherVal.toFixed(2)}`}
                      className="w-full h-8 px-2.5 text-right font-mono font-bold rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-200"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Elaborated GST Taxes & Ledger Breakdown */}
            <div className="space-y-4">
              <div className="p-3 sm:p-4 bg-slate-900 border border-slate-800 rounded-xl text-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2 mb-3">
                  <div className="text-xs font-black uppercase tracking-wider text-slate-300 flex items-center gap-2">
                    <span>🏛️ Comprehensive GST Tax Ledger & Rate Slabs</span>
                  </div>
                  <span className={`text-[10px] font-black px-2 py-0.5 rounded-full ${
                    isInterState 
                      ? 'bg-blue-900/60 text-blue-300 border border-blue-700' 
                      : 'bg-emerald-900/60 text-emerald-300 border border-emerald-700'
                  }`}>
                    {isInterState ? '🌐 INTER-STATE (IGST)' : '🏛️ INTRA-STATE (CGST + SGST)'}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4 text-center">
                  <div>
                    <div className="text-[10px] uppercase font-bold text-slate-400">Taxable Goods Value</div>
                    <div className="font-mono font-black text-sm text-white">₹{taxableSubtotal.toFixed(2)}</div>
                  </div>
                  {!isInterState ? (
                    <>
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Total Central GST (CGST)</div>
                        <div className="font-mono font-bold text-sm text-amber-400">₹{cgstVal.toFixed(2)}</div>
                      </div>
                      <div>
                        <div className="text-[10px] uppercase font-bold text-slate-400">Total State GST (SGST)</div>
                        <div className="font-mono font-bold text-sm text-amber-400">₹{sgstVal.toFixed(2)}</div>
                      </div>
                    </>
                  ) : (
                    <div>
                      <div className="text-[10px] uppercase font-bold text-slate-400">Total Integrated GST (IGST)</div>
                      <div className="font-mono font-bold text-sm text-blue-400">₹{igstVal.toFixed(2)}</div>
                    </div>
                  )}
                  <div>
                    <div className="text-[10px] uppercase font-bold text-slate-400">Total GST Tax</div>
                    <div className="font-mono font-black text-sm text-emerald-400">₹{totalGstTax.toFixed(2)}</div>
                  </div>
                </div>
              </div>

              {/* Rate-wise Elaborate GST Slabs Breakdown Table */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden bg-white dark:bg-slate-900">
                <div className="px-3 sm:px-4 py-2.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-black text-xs text-slate-800 dark:text-slate-200 uppercase tracking-tight">
                    Elaborated Tax Breakdown by GST Rate Slab
                  </span>
                  <span className="text-[10px] text-slate-500 font-medium">
                    Calculated for all items & logistics charges
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] lg:min-w-0 text-left text-xs">
                    <thead className="bg-slate-100/70 dark:bg-slate-950 text-slate-600 dark:text-slate-400 uppercase font-bold text-[10px] tracking-wider border-b border-slate-200 dark:border-slate-800">
                      <tr>
                        <th className="px-3.5 py-2.5">GST Rate Slab</th>
                        <th className="px-3.5 py-2.5 text-right">Taxable Amount (₹)</th>
                        {!isInterState ? (
                          <>
                            <th className="px-3.5 py-2.5 text-right">CGST Rate</th>
                            <th className="px-3.5 py-2.5 text-right">CGST Amount (₹)</th>
                            <th className="px-3.5 py-2.5 text-right">SGST Rate</th>
                            <th className="px-3.5 py-2.5 text-right">SGST Amount (₹)</th>
                          </>
                        ) : (
                          <>
                            <th className="px-3.5 py-2.5 text-right">IGST Rate</th>
                            <th className="px-3.5 py-2.5 text-right">IGST Amount (₹)</th>
                          </>
                        )}
                        <th className="px-3.5 py-2.5 text-right font-black">Total Tax (₹)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
                      {orderGstSlabs && orderGstSlabs.length > 0 ? (
                        orderGstSlabs.map((slab) => (
                          <tr key={slab.rate} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40">
                            <td className="px-3.5 py-2.5 font-sans font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                              <span className="w-2 h-2 rounded-full bg-indigo-500" />
                              <span>{slab.rate}% GST Slab</span>
                            </td>
                            <td className="px-3.5 py-2.5 text-right font-bold text-slate-700 dark:text-slate-300">
                              ₹{slab.taxableAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            {!isInterState ? (
                              <>
                                <td className="px-3.5 py-2.5 text-right text-slate-500">
                                  {slab.halfRate}%
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-bold text-amber-600 dark:text-amber-400">
                                  ₹{slab.cgstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                                <td className="px-3.5 py-2.5 text-right text-slate-500">
                                  {slab.halfRate}%
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-bold text-amber-600 dark:text-amber-400">
                                  ₹{slab.sgstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              </>
                            ) : (
                              <>
                                <td className="px-3.5 py-2.5 text-right text-slate-500">
                                  {slab.rate}%
                                </td>
                                <td className="px-3.5 py-2.5 text-right font-bold text-blue-600 dark:text-blue-400">
                                  ₹{slab.igstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                </td>
                              </>
                            )}
                            <td className="px-3.5 py-2.5 text-right font-black text-emerald-600 dark:text-emerald-400">
                              ₹{slab.totalTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td colSpan={isInterState ? 4 : 6} className="px-3.5 py-4 text-center text-slate-400 font-sans italic">
                            No taxable items with active GST rate slabs found.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot className="bg-slate-50 dark:bg-slate-950 font-bold border-t border-slate-200 dark:border-slate-800">
                      <tr>
                        <td className="px-3.5 py-2.5 text-slate-700 dark:text-slate-300 font-sans">Total Ledger Slabs</td>
                        <td className="px-3.5 py-2.5 text-right font-mono text-slate-900 dark:text-white">
                          ₹{taxableSubtotal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        {!isInterState ? (
                          <>
                            <td className="px-3.5 py-2.5 text-right text-slate-400">-</td>
                            <td className="px-3.5 py-2.5 text-right font-mono text-amber-600 dark:text-amber-400">
                              ₹{cgstVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                            <td className="px-3.5 py-2.5 text-right text-slate-400">-</td>
                            <td className="px-3.5 py-2.5 text-right font-mono text-amber-600 dark:text-amber-400">
                              ₹{sgstVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </>
                        ) : (
                          <>
                            <td className="px-3.5 py-2.5 text-right text-slate-400">-</td>
                            <td className="px-3.5 py-2.5 text-right font-mono text-blue-600 dark:text-blue-400">
                              ₹{igstVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                            </td>
                          </>
                        )}
                        <td className="px-3.5 py-2.5 text-right font-mono font-black text-emerald-600 dark:text-emerald-400">
                          ₹{totalGstTax.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ── TAB 5: ATTACHMENTS & PROOF PHOTOS ── */}
        {activeStudioTab === 'attachments' && (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5 shadow-xs text-xs space-y-4">
            
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <div className="font-extrabold text-sm text-slate-800 dark:text-slate-200 flex items-center gap-2">
                  <Paperclip className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>Order Document Attachments & Proof Photos</span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5 break-words">
                  Images are saved directly to server directory <span className="font-mono font-bold text-slate-700 dark:text-slate-300">@[UPLOADS_DIR]</span> prefixed with Order ID (<span className="font-mono font-bold text-amber-600">{selectedOrder.docNo || selectedOrder.referenceNo}</span>).
                </p>
              </div>

              {/* Upload Triggers */}
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <input
                  type="file"
                  ref={cameraInputRef}
                  accept="image/*"
                  capture="environment"
                  onChange={handleAttachmentUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isUploadingAttachment}
                  onClick={() => cameraInputRef.current?.click()}
                  className="flex-1 sm:flex-none justify-center px-3.5 py-1.5 bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  <Camera className="w-4 h-4 shrink-0" />
                  <span>{isUploadingAttachment ? 'Uploading...' : 'Take Camera Photo'}</span>
                </button>

                <input
                  type="file"
                  ref={galleryInputRef}
                  accept="image/*,application/pdf"
                  onChange={handleAttachmentUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isUploadingAttachment}
                  onClick={() => galleryInputRef.current?.click()}
                  className="flex-1 sm:flex-none justify-center px-3.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs rounded-xl flex items-center gap-1.5 cursor-pointer shadow-xs disabled:opacity-50"
                >
                  <ImageIcon className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>{isUploadingAttachment ? 'Uploading...' : 'Upload from Gallery'}</span>
                </button>
              </div>
            </div>

            {/* Attachments List */}
            {attachments.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-1">
                {attachments.map(att => (
                  <div
                    key={att.id}
                    className="p-3 border border-slate-200 dark:border-slate-800 rounded-xl bg-slate-50/50 dark:bg-slate-800/40 flex flex-col justify-between space-y-2 group shadow-xs"
                  >
                    <div className="flex items-start gap-3">
                      {(() => {
                        const isPdf = att.filename?.toLowerCase().endsWith('.pdf') || att.url?.toLowerCase().includes('.pdf');
                        return (
                          <div
                            onClick={() => {
                              if (isPdf) {
                                window.open(att.url, '_blank');
                              } else {
                                setPreviewPhotoUrl(att.url);
                              }
                            }}
                            className="w-16 h-16 rounded-lg bg-slate-200 dark:bg-slate-700 overflow-hidden shrink-0 border border-slate-300 dark:border-slate-600 cursor-pointer relative group-hover:opacity-90 flex items-center justify-center"
                            title={isPdf ? 'Click to open PDF' : 'Click to preview image'}
                          >
                            {isPdf ? (
                              <div className="w-full h-full flex flex-col items-center justify-center bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400">
                                <FileText className="w-6 h-6" />
                                <span className="text-[9px] font-bold mt-0.5 tracking-wider">PDF</span>
                              </div>
                            ) : (
                              <img
                                src={att.url}
                                alt={att.filename}
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  e.target.onerror = null;
                                  e.target.src = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="100%" height="100%" fill="%23cbd5e1"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" font-size="10" fill="%23475569">Doc</text></svg>';
                                }}
                              />
                            )}
                            <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                              <Eye className="w-4 h-4 text-white" />
                            </div>
                          </div>
                        );
                      })()}

                      <div className="flex-1 min-w-0">
                        <div className="font-mono font-bold text-xs text-slate-800 dark:text-slate-200 truncate" title={att.filename}>
                          {att.filename}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Order ID: <span className="font-bold text-amber-600">{att.orderId || selectedOrder.docNo}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">
                          {att.fileSize} • {att.uploadedAt}
                        </div>
                        <span className="inline-block mt-1 px-1.5 py-0.2 rounded text-[9.5px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                          Saved in UPLOADS_DIR
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                      <button
                        type="button"
                        onClick={() => window.open(att.url, '_blank')}
                        className="text-indigo-600 dark:text-indigo-400 font-bold hover:underline cursor-pointer flex items-center gap-1 text-[11px]"
                      >
                        <ExternalLink className="w-3 h-3" /> View Full
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveAttachment(att.id)}
                        className="text-rose-500 hover:text-rose-700 font-bold cursor-pointer text-[11px] ml-2"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 border border-dashed border-slate-300 dark:border-slate-700 rounded-xl text-center space-y-2">
                <Paperclip className="w-8 h-8 text-slate-400 mx-auto" />
                <div className="font-bold text-slate-700 dark:text-slate-300">No attachments uploaded yet for this Sales Order</div>
                <p className="text-slate-400 text-[11px]">
                  Click Take Camera Photo to snap delivery/PO slip on mobile, or Upload from Gallery to attach invoice docs.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ── TAB 6: PRINTABLE PDF PREVIEW ── */}
        {activeStudioTab === 'pdf' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 flex-wrap gap-3">
              <div className="flex items-center gap-3 sm:gap-4 flex-wrap w-full lg:w-auto">
                {/* Format selection */}
                <div className="flex flex-wrap items-center gap-2 max-w-full">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Format:</span>
                  <div className="inline-flex flex-wrap max-w-full bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-0.5">
                    <button
                      type="button"
                      onClick={() => setLayoutMode('A4')}
                      className={`px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                        layoutMode === 'A4'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      A4 Standard Tax Invoice
                    </button>
                    <button
                      type="button"
                      onClick={() => setLayoutMode('POS')}
                      className={`px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                        layoutMode === 'POS'
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      80mm Thermal Receipt Slip
                    </button>
                  </div>
                </div>

                {/* Pricing Mode: With Rate vs Without Rate (hidden for Free Sample Orders) */}
                {!isSample && (
                  <div className="flex flex-wrap items-center gap-2 max-w-full">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Pricing Mode:</span>
                    <div className="inline-flex flex-wrap max-w-full bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-0.5">
                      <button
                        type="button"
                        onClick={() => setPriceMode('WITH_RATE')}
                        className={`px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                          priceMode === 'WITH_RATE'
                            ? 'bg-indigo-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                        }`}
                      >
                        With Rate
                      </button>
                      <button
                        type="button"
                        onClick={() => setPriceMode('WITHOUT_RATE')}
                        className={`px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                          priceMode === 'WITHOUT_RATE'
                            ? 'bg-amber-600 text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                        }`}
                      >
                        Without Rate
                      </button>
                    </div>
                  </div>
                )}

                {/* Category Summary: With Category Wise vs Without Category Wise */}
                <div className="flex flex-wrap items-center gap-2 max-w-full">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">Category Summary:</span>
                  <div className="inline-flex flex-wrap max-w-full bg-slate-100 dark:bg-slate-800 p-1 rounded-xl gap-0.5">
                    <button
                      type="button"
                      onClick={() => setCategoryMode('WITH_CATEGORY')}
                      className={`px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                        categoryMode === 'WITH_CATEGORY'
                          ? 'bg-indigo-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      With Category Wise
                    </button>
                    <button
                      type="button"
                      onClick={() => setCategoryMode('WITHOUT_CATEGORY')}
                      className={`px-2.5 sm:px-3 py-1 rounded-lg text-[11px] sm:text-xs font-bold transition-all cursor-pointer ${
                        categoryMode === 'WITHOUT_CATEGORY'
                          ? 'bg-amber-600 text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
                      }`}
                    >
                      Without Category Wise
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <Button 
                  onClick={handlePrintActivePdf} 
                  className="bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer h-8 px-3"
                >
                  <Printer className="w-3.5 h-3.5 mr-1" /> Spool Print
                </Button>
                <Button 
                  onClick={handleDownloadActivePdf} 
                  className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer h-8 px-3"
                >
                  <Download className="w-3.5 h-3.5 mr-1" /> Download
                </Button>
              </div>
            </div>

            <div className="w-full min-h-[420px] sm:min-h-[560px] lg:min-h-[700px] border border-slate-200 dark:border-slate-800 rounded-2xl sm:rounded-3xl overflow-hidden bg-slate-950 shadow-xl relative">
              {activePdfUrl ? (
                <iframe
                  id="sales-detail-pdf-frame"
                  src={activePdfUrl}
                  className="w-full h-[450px] sm:h-[580px] lg:h-[700px] border-none"
                  title="Invoice Vector PDF Frame"
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500 gap-2">
                  <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
                  <span className="text-xs font-semibold">Compiling PDF Vector...</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ── BOTTOM FINANCIAL TOTALS & REMARKS AUDIT BAR ── */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5 shadow-xs text-xs space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6">
            
            {/* Left Side: Audit & Remarks (Cols 6) */}
            <div className="lg:col-span-6 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {!isSample ? (
                  <div>
                    <label className="block text-slate-500 font-bold mb-1">Payment Terms</label>
                    <input
                      type="text"
                      readOnly
                      value={editForm.paymentTerms || selectedOrder.paymentTerms || (selectedOrder.paymentStatus === 'PAID' ? 'Immediate / PAID' : 'Net 30')}
                      className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 font-bold"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-teal-600 dark:text-teal-400 font-bold mb-1">Sample Classification</label>
                    <input
                      type="text"
                      readOnly
                      value="Free Sample (No Charge)"
                      className="w-full h-8 px-2.5 rounded-lg border border-teal-200 dark:border-teal-800 bg-teal-50/70 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300 font-bold"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-slate-500 font-bold mb-1">Owner / Creator</label>
                  <input
                    type="text"
                    readOnly
                    value={editForm.owner}
                    className="w-full h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 font-bold"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-500 font-bold mb-1">Remarks & Dispatch Notes</label>
                <textarea
                  rows={3}
                  disabled={!isEditing}
                  value={editForm.remarks}
                  onChange={(e) => setEditForm(prev => ({ ...prev, remarks: e.target.value }))}
                  placeholder="Enter dispatch notes, production priority, terms, or customer special requests..."
                  className="w-full p-2.5 text-xs rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-indigo-500 disabled:bg-slate-50 dark:disabled:bg-slate-950/60 disabled:text-slate-600 dark:disabled:text-slate-400"
                />
              </div>

              {!isSample ? (
                <div className="p-3 bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] uppercase font-bold text-slate-400 block mb-0.5">Amount in Words:</span>
                  <span className="font-bold text-slate-800 dark:text-slate-200 italic">{amountInWords}</span>
                </div>
              ) : (
                <div className="p-3 bg-teal-50/70 dark:bg-teal-950/30 rounded-xl border border-teal-200 dark:border-teal-800">
                  <span className="text-[10px] uppercase font-bold text-teal-700 dark:text-teal-300 block mb-0.5">Sample Stock & Accounting Treatment:</span>
                  <span className="font-semibold text-teal-800 dark:text-teal-200">
                    Warehouse inventory is deducted via FEFO lot allocation. Financial billing, GST, and receivables are disabled for Free Sample dispatch.
                  </span>
                </div>
              )}
            </div>

            {/* Right Side: Financial Ledger Summary (or Sample Dispatch Summary) (Cols 6) */}
            {isSample ? (
              <div className="lg:col-span-6 space-y-2 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 lg:pl-6 pt-3 lg:pt-0">
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Sample Line Items:</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{productLines.length} items</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Total Sample Quantity Dispatched:</span>
                  <span className="font-mono font-bold text-teal-700 dark:text-teal-300">{categoryBifurcationData.totalQty} units</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Inventory Status:</span>
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">FEFO Stock Deducted</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">GST & Commercial Billing:</span>
                  <span className="font-semibold text-slate-600 dark:text-slate-400">Not Applicable (Free Sample)</span>
                </div>
                <div className="flex flex-wrap justify-between items-center gap-2 pt-2 text-sm border-t-2 border-teal-200 dark:border-teal-800">
                  <span className="font-black text-slate-900 dark:text-white uppercase">Chargeable Value:</span>
                  <span className="font-black text-teal-600 dark:text-teal-400 text-base sm:text-lg font-mono">
                    Free Sample (No Charge)
                  </span>
                </div>
              </div>
            ) : (
              <div className="lg:col-span-6 space-y-2 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 lg:pl-6 pt-3 lg:pt-0">
                <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                  <span className="text-slate-500">Total Product Amount:</span>
                  <span className="font-mono font-bold text-slate-800 dark:text-slate-200">₹{totalProductAmount.toFixed(2)} INR</span>
                </div>

                {discountVal > 0 && (
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500">Discount Amount:</span>
                    <span className="font-mono text-rose-500">-₹{discountVal.toFixed(2)} INR</span>
                  </div>
                )}

                {freightVal > 0 && (
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500">{freightRateLabel}:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">₹{freightVal.toFixed(2)} INR</span>
                  </div>
                )}

                {packingVal > 0 && (
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500">{packingRateLabel}:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">₹{packingVal.toFixed(2)} INR</span>
                  </div>
                )}

                {loadingVal > 0 && (
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500">{loadingRateLabel}:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">₹{loadingVal.toFixed(2)} INR</span>
                  </div>
                )}

                {otherVal > 0 && (
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500">{otherRateLabel}:</span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">₹{otherVal.toFixed(2)} INR</span>
                  </div>
                )}

                <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 px-1.5 rounded">
                  <span className="text-slate-700 dark:text-slate-200 font-bold">{productAndChargesLabel}:</span>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">₹{totalProductAndCharges.toFixed(2)} INR</span>
                </div>

                {/* Dynamic Rate-wise GST Slabs Breakdown */}
                {orderGstSlabs && orderGstSlabs.length > 0 ? (
                  orderGstSlabs.map(slab => (
                    <React.Fragment key={slab.rate}>
                      {!isInterState ? (
                        <>
                          <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                            <span className="text-slate-500 flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              Central GST (CGST {slab.halfRate}%):
                            </span>
                            <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                              ₹{slab.cgstAmount.toFixed(2)} INR
                            </span>
                          </div>
                          <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                            <span className="text-slate-500 flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                              State GST (SGST {slab.halfRate}%):
                            </span>
                            <span className="font-mono font-bold text-amber-600 dark:text-amber-400">
                              ₹{slab.sgstAmount.toFixed(2)} INR
                            </span>
                          </div>
                        </>
                      ) : (
                        <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                          <span className="text-slate-500 flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                            Integrated GST (IGST {slab.rate}%):
                          </span>
                          <span className="font-mono font-bold text-blue-600 dark:text-blue-400">
                            ₹{slab.igstAmount.toFixed(2)} INR
                          </span>
                        </div>
                      )}
                    </React.Fragment>
                  ))
                ) : (
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500">GST Taxes (CGST+SGST / IGST):</span>
                    <span className="font-mono font-bold text-amber-600 dark:text-amber-400">₹{totalGstTax.toFixed(2)} INR</span>
                  </div>
                )}

                <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 px-2 rounded-lg">
                  <span className="font-bold text-slate-700 dark:text-slate-300">Total GST Tax:</span>
                  <span className="font-mono font-black text-amber-600 dark:text-amber-400">₹{totalGstTax.toFixed(2)} INR</span>
                </div>

                {roundOffVal !== 0 && (
                  <div className="flex justify-between py-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-slate-500">Round-Off Adjustment:</span>
                    <span className="font-mono text-slate-500">₹{roundOffVal.toFixed(2)} INR</span>
                  </div>
                )}

                <div className="flex flex-wrap justify-between items-center gap-2 pt-2 text-sm border-t-2 border-slate-200 dark:border-slate-700">
                  <span className="font-black text-slate-900 dark:text-white uppercase">Net Grand Total:</span>
                  <span className="font-black text-emerald-600 dark:text-emerald-400 text-base sm:text-lg font-mono">
                    ₹{grandTotalVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} INR
                  </span>
                </div>

                <div className="flex flex-wrap justify-between items-center gap-2 text-xs pt-1 text-slate-600 dark:text-slate-400">
                  <span>Advance Paid: <strong className="font-mono text-slate-800 dark:text-white">₹{advancePaidVal.toFixed(2)}</strong></span>
                  <span>Balance Due: <strong className="font-mono text-emerald-600 dark:text-emerald-400 text-sm">₹{balanceDueVal.toFixed(2)}</strong></span>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Modal for Zooming Attached Photos */}
        {previewPhotoUrl && (
          <div 
            onClick={() => setPreviewPhotoUrl(null)}
            className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex items-center justify-center p-4 cursor-pointer"
          >
            <div className="relative max-w-4xl max-h-[90vh] bg-slate-900 p-2 rounded-2xl overflow-hidden shadow-2xl">
              <button
                type="button"
                onClick={() => setPreviewPhotoUrl(null)}
                className="absolute top-4 right-4 bg-slate-800/80 hover:bg-slate-700 text-white rounded-full p-2 cursor-pointer z-10"
              >
                <X className="w-5 h-5" />
              </button>
              <img
                src={previewPhotoUrl}
                alt="Order Document Attachment Zoom"
                className="max-w-full max-h-[85vh] object-contain rounded-xl"
              />
            </div>
          </div>
        )}

        {/* SAP Document Flow & Lifecycle Audit History Modal */}
        <DocumentFlowModal
          isOpen={flowModalState.isOpen}
          onClose={() => setFlowModalState({ isOpen: false, orderId: null, docNo: '', order: null })}
          orderId={flowModalState.orderId || flowModalState.order?.id}
          initialDocNo={flowModalState.docNo || flowModalState.order?.docNo || flowModalState.order?.referenceNo}
          initialOrder={flowModalState.order}
          onNavigateOrder={(targetId) => {
            setSearchParams({ id: targetId });
          }}
        />
        <ShipmentTrackingModal
          isOpen={Boolean(trackingModalOrder)}
          onClose={() => setTrackingModalOrder(null)}
          order={trackingModalOrder}
          onSaved={handleTrackingSaved}
        />
        <PaymentStatusEditModal
          isOpen={Boolean(paymentEditOrder)}
          onClose={() => setPaymentEditOrder(null)}
          order={paymentEditOrder}
          customerOrderId={paymentEditOrder ? getCustomerOrderId(paymentEditOrder) : ''}
          onSaved={handlePaymentEditSaved}
        />

        {/* Product Price Management & History Intelligence Modal */}
        <ProductPriceHistoryModal
          isOpen={!!priceHistoryModalProduct}
          product={priceHistoryModalProduct}
          onClose={() => setPriceHistoryModalProduct(null)}
        />
      </div>
    );
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // ── TABLE LIST VIEW: COMPACT, ZERO-OVERFLOW SHARED ROW & CARD HELPERS ───────
  // ─────────────────────────────────────────────────────────────────────────────
  const getOrderRowMeta = (order) => {
    const isPos = order.type === 'POS';
    const isInvoice = order.type === 'Invoice';
    const isQuote = order.type === 'Quotation';
    const isSample = order.type === 'Sample Order' || order.orderMode === 'SAMPLE' || Boolean(order.isSample);
    const isNeedPlanning = order.status === 'Waiting for Production' || order.orderMode === 'NEED_PLANNING';
    const isSO = order.type === 'Sales Order';
    const isConvertedQuote = isQuote && (order.status === 'Converted' || order.isConvertedQuote || (order.childOrders && order.childOrders.length > 0));
    const convertedTarget = order.convertedToOrder || (order.childOrders && order.childOrders[0]) || order.documentChain?.find(d => d.type === 'Sales Order');
    const isInvoicedOrder = isSalesOrderConvertedToInvoice(order);
    const invoicedTarget = order.invoicedToOrder || (order.childOrders && order.childOrders.find(c => c.type === 'Invoice' || c.orderType === 'Invoice')) || order.documentChain?.find(d => d.type === 'Invoice');
    const isDelivered = String(order.status || '').trim().toLowerCase().includes('delivered');
    const isInvoicedOrDeliveredDoc = isInvoice || isInvoicedOrder || isDelivered;
    const isDocLocked = isConvertedQuote || isInvoicedOrder;
    const taxBreakdown = computeSalesOrderTaxBreakdown(order);
    const grandTotalVal = taxBreakdown.grandTotal;
    const withoutGstVal = taxBreakdown.withoutGst;
    const totalTaxVal = taxBreakdown.gstAmount;
    const taxTypeLabel = taxBreakdown.taxTypeLabel;
    const totalItemQty = (order.items || [])
      .filter(it => !it.isPackingCharge && !it.is_packing_charge)
      .reduce((s, it) => s + Number(it.quantity || 0), 0);
    const displayDocNo = (order.docNo && order.docNo !== 'NaN' && !order.docNo.includes('NaN')) ? order.docNo : (order.referenceNo || 'INV0001262711');
    const partyName = order.customerName || order.customer?.name || (isPos ? 'Walk-in Cash Customer' : 'Unregistered Client');
    const isB2B = order.customer?.customerType === 'B2B' || order.customer?.customerType === 'DISTRIBUTOR' || order.customer?.customerType === 'WHOLESALE';

    return {
      isPos,
      isInvoice,
      isQuote,
      isSample,
      isNeedPlanning,
      isSO,
      isConvertedQuote,
      convertedTarget,
      isInvoicedOrder,
      invoicedTarget,
      isDelivered,
      isInvoicedOrDeliveredDoc,
      isDocLocked,
      grandTotalVal,
      withoutGstVal,
      totalTaxVal,
      taxTypeLabel,
      totalItemQty,
      displayDocNo,
      partyName,
      isB2B
    };
  };

  const renderCustomerOrderBadge = (order, compact = false) => {
    const code = getCustomerOrderId(order);
    if (!code) {
      return compact ? null : (
        <span className="text-[10px] font-mono text-slate-300 dark:text-slate-600 select-none">—</span>
      );
    }
    const copyKey = `${order.id}-${code}`;
    const isCopied = copiedPortalId === copyKey;
    const statusMap = {
      DELIVERED_INVOICED: 'Delivered & Invoiced',
      ORDER_PLACED: 'Order Placed',
      ORDER_RECEIVED: 'Order Received',
      WAITING_FOR_DISPATCH: 'Waiting Dispatch',
      ON_PRODUCTION: 'On Production',
      OUT_FOR_DELIVERY: 'Out for Delivery',
      DELIVERED: 'Delivered'
    };
    const rawKey = String(order.portalOrder?.status || '').toUpperCase();
    const rawStatus = statusMap[rawKey] || rawKey.replace(/_/g, ' ');
    const isNativePortal = order.portalOrderSource === 'PORTAL' || order.portalOrder?.source === 'PORTAL';
    return (
      <div className={compact ? 'inline-flex items-center gap-1 flex-wrap' : 'flex flex-col items-start gap-0.5 min-w-0'}>
        <div className="inline-flex items-center gap-1 max-w-full">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              openDocumentFlowModal(order);
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-gradient-to-r from-emerald-50 to-teal-50 hover:from-emerald-100 hover:to-teal-100 dark:from-emerald-950/70 dark:to-teal-950/60 dark:hover:from-emerald-900/70 text-emerald-800 dark:text-emerald-300 border border-emerald-300/90 dark:border-emerald-700 font-mono text-[10px] font-extrabold shadow-2xs cursor-pointer transition-all max-w-full truncate"
            title={`Customer Order ID ${code}${isNativePortal ? ' (Customer Portal)' : ' (ERP Order)'} — click to open full timeline & details`}
          >
            <ShoppingBag className="w-2.5 h-2.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span className="truncate">{code}</span>
          </button>
          <button
            type="button"
            onClick={(e) => handleCopyPortalOrderId(e, code, copyKey)}
            className="p-1 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 text-slate-400 hover:text-emerald-700 dark:hover:text-emerald-300 cursor-pointer shrink-0 transition-colors"
            title={isCopied ? 'Copied!' : 'Copy Customer Order ID'}
            aria-label={`Copy Customer Order ID ${code}`}
          >
            {isCopied ? <Check className="w-2.5 h-2.5 text-emerald-600" /> : <Copy className="w-2.5 h-2.5" />}
          </button>
        </div>
        {!compact && (rawStatus || isNativePortal) && (
          <div className="flex items-center gap-1 flex-wrap max-w-full">
            {isNativePortal && (
              <span className="px-1 py-0.2 rounded bg-emerald-600 text-white text-[7.5px] font-black uppercase tracking-wider shrink-0">
                Store
              </span>
            )}
            {rawStatus && (
              <span className="text-[8.5px] font-bold uppercase tracking-wide text-emerald-700/80 dark:text-emerald-400/90 truncate">
                {rawStatus}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderChainBreadcrumbs = (order) => {
    const hasPortalLink = Boolean(getCustomerOrderId(order));
    if (!hasConversionHistory(order) && !hasPortalLink) return null;
    const chain = Array.isArray(order.documentChain) && order.documentChain.length > 1
      ? order.documentChain
      : [order.parentDoc || order.sourceOrder, order].filter(Boolean);
    const parentStageDocs = chain.filter(d => d && d.id !== order.id);
    return (
      <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openDocumentFlowModal(order);
          }}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs cursor-pointer transition-colors"
          title="Click to view full Customer Order → Sales Order → Invoice history"
        >
          <History className="w-3 h-3 shrink-0" />
          <span>History</span>
        </button>
        {parentStageDocs.map((chainDoc, cIdx) => (
          <span key={chainDoc.id || cIdx} className="inline-flex items-center text-[9.5px] font-mono text-slate-500 dark:text-slate-400">
            {cIdx > 0 && <span className="text-slate-300 dark:text-slate-600 px-0.5 font-bold">→</span>}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                openDocumentFlowModal(order);
              }}
              className="px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 dark:hover:bg-indigo-950/60 hover:text-indigo-700 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
              title={`Converted from ${chainDoc.type}: ${chainDoc.docNo || chainDoc.referenceNo} — click to open History`}
            >
              {chainDoc.type === 'Quotation' ? 'QT' : chainDoc.type === 'Sales Order' ? 'SO' : chainDoc.type}: {chainDoc.docNo || chainDoc.referenceNo}
            </button>
          </span>
        ))}
      </div>
    );
  };

  const renderPaymentBadge = (meta, order) => {
    if (meta.isSample) {
      return (
        <div className="flex flex-col items-center gap-0.5 text-center">
          <span className="px-1.5 py-0.5 text-[9.5px] font-bold rounded-full border leading-tight bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-500/30">
            Free Sample
          </span>
          <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 break-words leading-tight">
            No Charge
          </span>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-0.5 text-center">
        <span className={`px-1.5 py-0.5 text-[9.5px] font-bold rounded-full border leading-tight ${
          order.paymentStatus === 'PAID'
            ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/30'
            : order.paymentStatus === 'PARTIAL'
            ? 'bg-amber-500/10 text-amber-600 border-amber-500/30'
            : 'bg-rose-500/10 text-rose-600 border-rose-500/30'
        }`}>
          {order.paymentStatus || (meta.isPos ? 'PAID' : 'PENDING')}
        </span>
        <span className="text-[9.5px] font-mono text-slate-500 dark:text-slate-400 break-words leading-tight">
          {order.paymentTerms || (meta.isPos ? 'Cash' : 'Net 30')}
        </span>
      </div>
    );
  };

  const renderFulfillmentBadge = (meta, order) => {
    const { isConvertedQuote, isInvoicedOrder, isSO, isNeedPlanning } = meta;
    if (isConvertedQuote) {
      return (
        <button
          type="button"
          onClick={() => openDocumentFlowModal(order)}
          className="inline-flex items-center justify-center gap-1 px-2 py-0.5 text-[9.5px] font-bold leading-tight rounded-full bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300 border border-purple-300 dark:border-purple-800 shadow-xs hover:bg-purple-200 cursor-pointer transition-colors"
          title="Quotation converted to Sales Order (Locked)! Click to inspect flow & history."
        >
          <Lock className="w-2.5 h-2.5 text-purple-600 shrink-0" />
          <span>Converted</span>
        </button>
      );
    }
    if (isInvoicedOrder) {
      return (
        <button
          type="button"
          onClick={() => openDocumentFlowModal(order)}
          className="inline-flex items-center justify-center gap-1 px-2 py-0.5 text-[9.5px] font-bold leading-tight rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800 shadow-xs hover:bg-emerald-200 cursor-pointer transition-colors"
          title="Sales Order converted to Tax Invoice (Locked)! Click to inspect flow & history."
        >
          <Lock className="w-2.5 h-2.5 text-emerald-600 shrink-0" />
          <span>Invoiced</span>
        </button>
      );
    }
    if (isSO && !isInvoicedOrder) {
      return (
        <span className="inline-flex items-center justify-center gap-1 px-2 py-0.5 text-[9.5px] font-bold leading-tight rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-900 dark:text-amber-300 border border-amber-300 dark:border-amber-800 shadow-xs">
          <Factory className="w-2.5 h-2.5 text-amber-600 animate-pulse shrink-0" />
          <span>Need Production</span>
        </span>
      );
    }
    if (isNeedPlanning) {
      return (
        <span className="inline-flex items-center justify-center gap-1 px-2 py-0.5 text-[9.5px] font-bold leading-tight rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping shrink-0" />
          <span>Need Planning</span>
        </span>
      );
    }
    return (
      <span className={`inline-flex items-center justify-center px-2 py-0.5 text-[9.5px] font-bold leading-tight rounded-full border ${
        order.status === 'Delivered'
          ? 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20'
          : order.status === 'Ready for Shipment' || order.status === 'Confirmed'
          ? 'bg-blue-500/10 text-blue-700 border-blue-500/20'
          : order.status === 'Converted'
          ? 'bg-purple-500/10 text-purple-700 border-purple-500/20'
          : 'bg-amber-500/10 text-amber-700 border-amber-500/20'
      }`}>
        {order.status || 'Confirmed'}
      </span>
    );
  };

  const renderOrderActionButtons = (meta, order, showLabels = false) => {
    const {
      isPos,
      isSO,
      isQuote,
      isNeedPlanning,
      isDocLocked,
      isConvertedQuote,
      convertedTarget,
      isInvoicedOrder,
      invoicedTarget,
      isInvoicedOrDeliveredDoc
    } = meta;

    const btnSize = showLabels ? 'h-6.5 px-2' : 'w-6 h-6';
    const iconBtnSize = showLabels ? 'w-6.5 h-6.5' : 'w-6 h-6';
    const iconCls = 'w-3 h-3';

    return (
      <div className={`flex flex-wrap items-center ${showLabels ? 'justify-start gap-1.5' : 'justify-center gap-1'}`}>
        {isSO && !isInvoicedOrder && (
          <button
            type="button"
            onClick={() => navigate(`/production/standard/add?salesOrderId=${order.id}`)}
            className="h-6 px-1.5 rounded-md flex items-center gap-1 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white text-[9.5px] font-bold shadow-xs transition-transform active:scale-95 cursor-pointer"
            title="Produce this order in Standard Production"
          >
            <Factory className="w-2.5 h-2.5 shrink-0" />
            <span>Produce</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => setSearchParams({ id: order.id })}
          className={`${showLabels ? `${btnSize} text-[9.5px] font-bold` : iconBtnSize} rounded-md flex items-center justify-center gap-1 bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs transition-transform active:scale-95 cursor-pointer`}
          title="View Details (SAP Document Studio)"
        >
          <Eye className={iconCls} />
          {showLabels && <span>View</span>}
        </button>

        <button
          type="button"
          onClick={() => openDocumentFlowModal(order)}
          className="h-6 px-1.5 gap-1 font-bold text-[9.5px] rounded-md flex items-center justify-center bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:hover:bg-indigo-900/80 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shadow-xs transition-transform active:scale-95 cursor-pointer"
          title="View Entire Order Timeline (Customer Order → Sales Order → Invoice → Courier)"
        >
          <History className={iconCls} />
          <span>Timeline</span>
        </button>

        {(order.type === 'Invoice' || isSO) && !isReadOnly && (
          <button
            type="button"
            onClick={() => setTrackingModalOrder(order)}
            className={`${iconBtnSize} rounded-md flex items-center justify-center border shadow-xs transition-transform active:scale-95 cursor-pointer ${
              order.shipmentTracking
                ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
                : 'bg-cyan-50 hover:bg-cyan-100 text-cyan-700 dark:bg-cyan-950/60 dark:text-cyan-300 border-cyan-300 dark:border-cyan-700'
            }`}
            title={order.shipmentTracking ? `Update Courier Tracking (${order.shipmentTracking.courierCompany}: ${order.shipmentTracking.awbNumber})` : 'Add Courier & Shipment Tracking Details'}
            aria-label={order.shipmentTracking ? 'Update courier tracking' : 'Add courier details'}
          >
            <Truck className={iconCls} />
          </button>
        )}

        {isInvoicedOrDeliveredDoc ? (
          !isReadOnly && (
            <button
              type="button"
              onClick={() => setPaymentEditOrder(order)}
              className={`${iconBtnSize} rounded-md flex items-center justify-center bg-amber-500 hover:bg-amber-600 text-white shadow-xs transition-transform active:scale-95 cursor-pointer`}
              title="Edit Payment Status Only (Invoice & item details are fixed)"
              aria-label="Edit payment status only"
            >
              <CreditCard className={iconCls} />
            </button>
          )
        ) : isDocLocked ? (
          <button
            type="button"
            disabled
            className={`${iconBtnSize} rounded-md flex items-center justify-center bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed`}
            title={isConvertedQuote ? "Locked: Converted Quotation is permanent and immutable" : "Locked: Converted Sales Order is permanent and immutable. Only downstream Tax Invoice can be edited."}
          >
            <Lock className={iconCls} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => navigate(isPos ? `/sales/billing?edit=${order.id}&from=/sales/list` : `/sales/order?edit=${order.id}&from=/sales/list`)}
            className={`${iconBtnSize} rounded-md flex items-center justify-center bg-amber-500 hover:bg-amber-600 text-white shadow-xs transition-transform active:scale-95 cursor-pointer`}
            title={isPos ? "Edit with POS" : "Edit in Order Studio"}
          >
            {isPos ? <ShoppingBag className={iconCls} /> : <FileText className={iconCls} />}
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setLayoutMode(isPos ? 'POS' : 'A4');
            setSearchParams({ id: order.id });
          }}
          className={`${iconBtnSize} rounded-md flex items-center justify-center border transition-transform active:scale-95 cursor-pointer ${
            isPos
              ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 dark:text-emerald-300 border-emerald-300 dark:border-emerald-700'
              : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
          }`}
          title={isPos ? "Print 80mm POS Slip" : "Print A4 Tax Invoice"}
        >
          <Printer className={iconCls} />
        </button>

        <button
          type="button"
          onClick={() => handleShareWhatsApp(order)}
          className={`${iconBtnSize} rounded-md flex items-center justify-center bg-emerald-500 hover:bg-emerald-600 text-white shadow-xs transition-transform active:scale-95 cursor-pointer`}
          title="Share on WhatsApp"
        >
          <WhatsAppIcon className={iconCls} />
        </button>

        <button
          type="button"
          onClick={() => handleResendEmail(order)}
          className={`${iconBtnSize} rounded-md flex items-center justify-center bg-blue-50 hover:bg-blue-100 text-blue-600 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 dark:text-blue-400 border border-blue-200 dark:border-blue-800 transition-transform active:scale-95 cursor-pointer`}
          title="Send Invoice to Email"
        >
          <Mail className={iconCls} />
        </button>

        {isNeedPlanning && (
          <button
            type="button"
            onClick={() => navigate(`/production/new?orderId=${order.id}`, { state: { orderId: order.id, triggerType: 'Order-Based' } })}
            className={`${iconBtnSize} rounded-md flex items-center justify-center bg-amber-500 hover:bg-amber-600 text-slate-950 shadow-xs transition-transform active:scale-95 cursor-pointer`}
            title="Plan Production Work Order"
          >
            <Play className={`${iconCls} fill-slate-950`} />
          </button>
        )}

        {!meta.isSample && order.status === 'Confirmed' && !isNeedPlanning && (
          <button
            type="button"
            onClick={() => handleStartProduction(order)}
            className={`${iconBtnSize} rounded-md flex items-center justify-center bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:hover:bg-amber-900/60 dark:text-amber-400 border border-amber-300 dark:border-amber-700 transition-transform active:scale-95 cursor-pointer`}
            title="Start Production Queue"
          >
            <Play className={`${iconCls} fill-amber-500`} />
          </button>
        )}

        {isConvertedQuote ? (
          <button
            type="button"
            onClick={() => convertedTarget ? setSearchParams({ id: convertedTarget.id }) : openDocumentFlowModal(order)}
            className={`${iconBtnSize} rounded-md flex items-center justify-center bg-purple-100 hover:bg-purple-200 text-purple-700 dark:bg-purple-950/80 dark:hover:bg-purple-900 dark:text-purple-300 border border-purple-300 dark:border-purple-700 transition-transform active:scale-95 cursor-pointer`}
            title={`Already Converted: View Sales Order #${convertedTarget?.docNo || ''}`}
          >
            <CheckCheck className={iconCls} />
          </button>
        ) : isQuote ? (
          <button
            type="button"
            disabled={convertingOrderId === order.id}
            onClick={() => handleConvertToOrder(order)}
            className={`${iconBtnSize} rounded-md flex items-center justify-center bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/60 dark:text-emerald-400 border border-emerald-300 dark:border-emerald-700 transition-transform active:scale-95 cursor-pointer disabled:opacity-50`}
            title="Convert Quotation to Confirmed Order"
          >
            <CheckCircle2 className={iconCls} />
          </button>
        ) : null}

        {isInvoicedOrder ? (
          <button
            type="button"
            onClick={() => invoicedTarget ? setSearchParams({ id: invoicedTarget.id }) : openDocumentFlowModal(order)}
            className={`${iconBtnSize} rounded-md flex items-center justify-center bg-emerald-100 hover:bg-emerald-200 text-emerald-700 dark:bg-emerald-950/80 dark:hover:bg-emerald-900 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700 transition-transform active:scale-95 cursor-pointer`}
            title={`Already Invoiced: View Tax Invoice #${invoicedTarget?.docNo || ''}`}
          >
            <CheckCheck className={`${iconCls} text-emerald-600 dark:text-emerald-300`} />
          </button>
        ) : (!isQuote && isSO && order.status !== 'Delivered') && (
          <button
            type="button"
            onClick={() => navigate(`/sales/order?convertFrom=${order.id}&mode=INVOICE`)}
            className={`${iconBtnSize} rounded-md flex items-center justify-center bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/60 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 transition-transform active:scale-95 cursor-pointer`}
            title="Convert to Tax Invoice"
          >
            <ArrowRight className={iconCls} />
          </button>
        )}

        {canDeleteSalesDocument(order, { isReadOnly }) && (
          <button
            type="button"
            disabled={deletingOrderId === order.id}
            onClick={() => handleDeleteOrder(order)}
            className={`${iconBtnSize} rounded-md flex items-center justify-center bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 dark:text-rose-400 border border-rose-200 dark:border-rose-800 transition-transform active:scale-95 cursor-pointer disabled:opacity-50`}
            title={`Delete ${order.type} (Audit logged & updates IN/OUT stock)`}
          >
            {deletingOrderId === order.id ? (
              <Loader2 className={`${iconCls} animate-spin`} />
            ) : (
              <Trash2 className={iconCls} />
            )}
          </button>
        )}
      </div>
    );
  };

  const renderDesktopOrderRow = (order, showChainBreadcrumbs = true) => {
    const meta = getOrderRowMeta(order);
    return (
      <tr key={order.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors border-b border-slate-100 dark:border-slate-800 last:border-none">
        {/* Date */}
        <td className="px-1.5 py-1.5 text-left align-middle text-slate-900 dark:text-white font-bold font-mono text-[11px] leading-tight whitespace-nowrap">
          <div>{new Date(order.createdAt).toLocaleDateString('en-GB')}</div>
        </td>

        {/* Document Ref */}
        <td className="px-1.5 py-1.5 align-middle">
          <div className="font-mono font-bold text-slate-900 dark:text-white text-[11px] break-all leading-tight">
            {meta.displayDocNo}
          </div>
          {showChainBreadcrumbs && renderChainBreadcrumbs(order)}
        </td>

        {/* Dedicated Customer Order ID (CP...) Column */}
        <td className="px-1.5 py-1.5 align-middle">
          {renderCustomerOrderBadge(order, false)}
        </td>

        {/* Customer Details */}
        <td className="px-1.5 py-1.5 align-middle">
          <div className="font-bold text-slate-800 dark:text-white text-[11px] flex items-center gap-1 flex-wrap leading-tight">
            <span className="break-words">{meta.partyName}</span>
            {meta.isB2B ? (
              <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[8.5px] font-black bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                <Building2 className="w-2.5 h-2.5" /> B2B
              </span>
            ) : (
              <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[8.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shrink-0">
                <User className="w-2.5 h-2.5" /> Retail
              </span>
            )}
          </div>
          {meta.isPos ? (
            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-0.5 text-[9.5px] text-slate-500 font-mono leading-tight">
              <span className="bg-slate-100 dark:bg-slate-800 px-1 py-0.2 rounded font-bold">{order.counterId || 'COUNTER-01'}</span>
              <span>• {order.cashierName || 'Staff'}</span>
            </div>
          ) : null}
        </td>

        {/* Payment */}
        <td className="px-1.5 py-1.5 text-center align-middle">
          {renderPaymentBadge(meta, order)}
        </td>

        {showTaxCols && (
          <>
            {/* Without GST */}
            <td className="px-1.5 py-1.5 text-right align-middle font-mono text-[10.5px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap">
              {meta.isSample ? (
                <span className="text-slate-400">₹0.00</span>
              ) : (
                formatSalesINR(meta.withoutGstVal)
              )}
            </td>

            {/* GST Amount */}
            <td className="px-1.5 py-1.5 text-right align-middle font-mono text-[10.5px] font-semibold whitespace-nowrap">
              {meta.isSample || meta.totalTaxVal <= 0 ? (
                <span className="text-slate-400">₹0.00</span>
              ) : (
                <div>
                  <div className="text-indigo-600 dark:text-indigo-400 font-bold leading-tight">
                    +{formatSalesINR(meta.totalTaxVal)}
                  </div>
                  <div className="text-[8.5px] text-slate-400 font-sans leading-tight">
                    {meta.taxTypeLabel}
                  </div>
                </div>
              )}
            </td>
          </>
        )}

        {/* Grand Total */}
        <td className="px-2 py-1.5 text-right align-middle">
          {meta.isSample ? (
            <>
              <div className="font-bold text-teal-700 dark:text-teal-300 text-[11px] leading-tight whitespace-nowrap">
                Free Sample
              </div>
              <div className="text-[9.5px] text-slate-500 font-mono whitespace-nowrap">
                {meta.totalItemQty > 0 ? `Qty: ${meta.totalItemQty} units` : 'No Charge'}
              </div>
            </>
          ) : (
            <>
              <div className="font-black text-slate-900 dark:text-white font-mono text-[11px] xl:text-xs leading-tight whitespace-nowrap">
                ₹{meta.grandTotalVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </div>
              {!showTaxCols && meta.totalTaxVal > 0 && (
                <div className="text-[9px] text-slate-400 font-mono whitespace-nowrap">
                  Tax: ₹{meta.totalTaxVal.toFixed(2)}
                </div>
              )}
            </>
          )}
        </td>

        {/* Fulfillment */}
        <td className="px-1.5 py-1.5 text-center align-middle">
          <div className="flex flex-col items-center gap-1">
            {renderFulfillmentBadge(meta, order)}
            {order.shipmentTracking?.awbNumber && (
              <a
                href={order.shipmentTracking.trackingUrl || '#'}
                target={order.shipmentTracking.trackingUrl ? '_blank' : undefined}
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (!order.shipmentTracking.trackingUrl) {
                    e.preventDefault();
                    setTrackingModalOrder(order);
                  }
                }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800 text-[8.5px] font-mono font-bold hover:bg-cyan-100 transition-colors max-w-full truncate"
                title={`${order.shipmentTracking.courierCompany} • AWB: ${order.shipmentTracking.awbNumber}`}
              >
                <Truck className="w-2.5 h-2.5 shrink-0" />
                <span className="truncate">{order.shipmentTracking.courierCompany}: {order.shipmentTracking.awbNumber}</span>
              </a>
            )}
          </div>
        </td>

        {/* Actions (wraps cleanly inside column, never clipped) */}
        <td className="px-1.5 py-1.5 text-center align-middle">
          {renderOrderActionButtons(meta, order, false)}
        </td>
      </tr>
    );
  };

  const renderMobileOrderCard = (order, showChainBreadcrumbs = true) => {
    const meta = getOrderRowMeta(order);
    return (
      <div key={order.id} className="p-2 sm:p-2.5 space-y-1.5 bg-white dark:bg-slate-900">
        {/* Top Row: Date + Doc No + Amount */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-0.5">
            <div className="text-[10.5px] text-slate-900 dark:text-white font-mono font-bold leading-tight">
              {new Date(order.createdAt).toLocaleDateString('en-GB')}
            </div>
            <div className="font-mono font-bold text-slate-900 dark:text-white text-[11px] break-all leading-tight">
              {meta.displayDocNo}
            </div>
          </div>

          <div className="text-right shrink-0">
            {meta.isSample ? (
              <>
                <div className="font-bold text-teal-700 dark:text-teal-300 text-xs">
                  Free Sample
                </div>
                <div className="text-[9.5px] text-slate-500 font-mono">
                  {meta.totalItemQty > 0 ? `Qty: ${meta.totalItemQty} units` : 'No Charge'}
                </div>
              </>
            ) : (
              <>
                <div className="font-black text-slate-900 dark:text-white font-mono text-xs">
                  ₹{meta.grandTotalVal.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </div>
                {showTaxCols ? (
                  <div className="text-[9.5px] text-slate-500 dark:text-slate-400 font-mono">
                    Excl GST: {formatSalesINR(meta.withoutGstVal)} • GST: +{formatSalesINR(meta.totalTaxVal)}
                  </div>
                ) : (
                  meta.totalTaxVal > 0 && (
                    <div className="text-[9.5px] text-slate-400 font-mono">
                      Tax: ₹{meta.totalTaxVal.toFixed(2)}
                    </div>
                  )
                )}
              </>
            )}
          </div>
        </div>

        {/* Customer Order ID Banner (Mobile & Tablet) */}
        {getCustomerOrderId(order) && (
          <div className="px-2 py-1.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-800/70 flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Customer Order ID
            </span>
            {renderCustomerOrderBadge(order, true)}
          </div>
        )}

        {showChainBreadcrumbs && renderChainBreadcrumbs(order)}

        {/* Party Info + Payment & Fulfillment */}
        <div className="pt-1 border-t border-slate-100 dark:border-slate-800/70 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="font-bold text-slate-800 dark:text-white text-[11px] flex items-center gap-1.5 flex-wrap leading-tight">
              <span className="break-words">{meta.partyName}</span>
              {meta.isB2B ? (
                <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[8.5px] font-black bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 shrink-0">
                  <Building2 className="w-2.5 h-2.5" /> B2B
                </span>
              ) : (
                <span className="inline-flex items-center gap-0.5 px-1 py-0.2 rounded text-[8.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700 shrink-0">
                  <User className="w-2.5 h-2.5" /> Retail
                </span>
              )}
            </div>
            {meta.isPos ? (
              <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[9.5px] text-slate-500 font-mono">
                <span className="bg-slate-100 dark:bg-slate-800 px-1 py-0.2 rounded font-bold">{order.counterId || 'COUNTER-01'}</span>
                <span>• {order.cashierName || 'Staff'}</span>
              </div>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {renderPaymentBadge(meta, order)}
            {renderFulfillmentBadge(meta, order)}
            {order.shipmentTracking?.awbNumber && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 text-cyan-800 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800 text-[9px] font-mono font-bold">
                <Truck className="w-2.5 h-2.5 shrink-0" />
                {order.shipmentTracking.courierCompany}: {order.shipmentTracking.awbNumber}
              </span>
            )}
          </div>
        </div>

        {/* Actions Bar */}
        <div className="pt-1 border-t border-slate-100 dark:border-slate-800">
          {renderOrderActionButtons(meta, order, true)}
        </div>
      </div>
    );
  };

  return (
    <div className="w-full max-w-full px-2.5 sm:px-4 lg:px-5 py-3 sm:py-4 space-y-3 mx-auto transition-all duration-300 overflow-x-hidden">
      <DashboardBackButton />
      
      {isReadOnly && (
        <div className="flex items-center gap-3 p-3.5 sm:p-4 bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-2xl text-amber-800 dark:text-amber-300 text-xs sm:text-sm font-medium mb-4">
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>You have <strong>Read-Only access</strong> to Sales Orders & Ledgers.</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2.5 pb-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-base sm:text-lg lg:text-xl font-bold tracking-tight text-slate-900 dark:text-white flex items-center">
              <FileText className="w-4 h-4 sm:w-5 sm:h-5 mr-1.5 text-indigo-600 shrink-0" />
              <span>Sales Orders & POS Transactions Registry</span>
            </h1>
            <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[9.5px] font-bold font-mono shrink-0">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              <span>LIVE AUTO-SYNC</span>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-medium">
            Commercial order registry: Walk-in POS, Direct In-Stock Orders, Make-to-Order Deficit Planning, Quotations, and Free Sample Orders.
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto justify-end shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={openDeletedAuditModal}
            className="col-span-2 sm:col-span-1 border-rose-200 dark:border-rose-800/70 bg-rose-50/70 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/30 dark:hover:bg-rose-900/50 dark:text-rose-300 font-bold text-[11px] h-8 px-2.5 sm:px-3 rounded-xl shadow-xs flex items-center justify-center gap-1.5 cursor-pointer"
            title="View Deleted Quotations & Sales Orders Audit File"
          >
            <History className="w-3.5 h-3.5 shrink-0" /> Deleted Audit
          </Button>
          <Button
            onClick={() => navigate('/sales/billing')}
            className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] h-8 px-2.5 sm:px-3 rounded-xl shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <ShoppingBag className="w-3.5 h-3.5 shrink-0" /> Retail POS
          </Button>
          <Button
            onClick={() => navigate('/sales/order?mode=SAMPLE')}
            className="bg-teal-600 hover:bg-teal-700 text-white font-bold text-[11px] h-8 px-2.5 sm:px-3 rounded-xl shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
            title="Create Free Sample Order (Deducts Stock Without Amount/GST)"
          >
            <Gift className="w-3.5 h-3.5 shrink-0" /> Sample Order
          </Button>
          <Button
            onClick={() => navigate('/sales/order')}
            className="bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] h-8 px-2.5 sm:px-3 rounded-xl shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5 shrink-0" /> Sales Order
          </Button>
        </div>
      </div>

      {/* ── COMMERCIAL CATEGORY TABS (RETAIL POS, TAX INVOICES, SALES ORDERS, QUOTATIONS, SAMPLE ORDERS) ── */}
      <div className="flex flex-col gap-2.5 text-[11px]">
        <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
          {[
            { id: 'ALL', label: 'All Transactions', count: tabCounts.all, icon: Layers },
            { id: 'POS', label: '⚡ Retail POS', count: tabCounts.pos, icon: ShoppingBag, color: 'text-emerald-600' },
            { id: 'Invoice', label: '💼 Tax Invoices', count: tabCounts.invoices, icon: FileText, color: 'text-indigo-600' },
            { id: 'Sales Order', label: '🛒 Sales Orders', count: tabCounts.salesOrders, icon: CheckCircle2, color: 'text-blue-600' },
            { id: 'Quotation', label: '📄 Quotations', count: tabCounts.quotations, icon: Sparkles, color: 'text-purple-600' },
            { id: 'Sample Order', label: '🎁 Sample Orders', count: tabCounts.sampleOrders || 0, icon: Gift, color: 'text-teal-600' },
            { id: 'PORTAL', label: 'Portal Orders', count: tabCounts.portalOrders || 0, icon: ShoppingBag, color: 'text-emerald-600' }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => { setTypeFilter(tab.id); setCurrentPage(1); }}
              className={`px-2.5 py-1.5 rounded-xl font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                typeFilter === tab.id
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-400'
              }`}
            >
              <tab.icon className={`w-3 h-3 ${tab.color || ''}`} />
              <span>{tab.label}</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[9.5px] font-mono font-bold ${
                typeFilter === tab.id ? 'bg-white/20 text-white dark:bg-slate-900/20 dark:text-slate-900' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
              }`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Search & Sort Row */}
        <div className="bg-slate-50/50 dark:bg-slate-900 p-2.5 sm:p-3 rounded-2xl border border-slate-200 dark:border-slate-800 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-2.5">
          <div className="relative w-full md:flex-1 md:max-w-md min-w-0">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <Input 
              placeholder="Search doc ref, Customer Order ID (CP...), customer, phone, GSTIN..." 
              className="pl-9 w-full bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs h-9 rounded-xl focus:ring-indigo-500"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap w-full md:w-auto">
            <div className="w-full sm:w-auto min-w-0">
              <POTimePeriodDropdown
                period={period}
                setPeriod={(p) => {
                  setPeriod(p);
                  setCurrentPage(1);
                }}
                customStartDate={customStartDate}
                setCustomStartDate={setCustomStartDate}
                customEndDate={customEndDate}
                setCustomEndDate={setCustomEndDate}
                appliedCustomStart={appliedCustomStart}
                appliedCustomEnd={appliedCustomEnd}
                handleApplyCustomRange={handleApplyCustomRange}
                handleClearCustomRange={handleClearCustomRange}
                dateBasis={dateBasis}
                setDateBasis={(basis) => {
                  setDateBasis(basis);
                  setCurrentPage(1);
                }}
                basisOptions={SALES_DATE_BASIS_OPTIONS}
                countLabel="Txns"
                periodDisplayText={periodDisplayText}
                matchCount={filteredOrders.length}
                isFetching={loading}
                triggerHeightClass="h-9 rounded-xl"
                triggerClassName="border-slate-200 dark:border-slate-700"
              />
            </div>

            <div className="flex items-center gap-1.5 flex-1 sm:flex-none min-w-0">
              <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <SearchableSelect
                value={paymentStatusFilter}
                onChange={(e) => setPaymentStatusFilter(e.target.value)}
                className="w-full sm:w-auto min-w-0 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 font-semibold h-9 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="ALL">All Payment Statuses</option>
                <option value="PAID">PAID</option>
                <option value="PARTIAL">PARTIAL</option>
                <option value="PENDING">PENDING</option>
              </SearchableSelect>
            </div>

            <div className="flex items-center gap-1.5 flex-1 sm:flex-none min-w-0">
              <ArrowUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <SearchableSelect
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="w-full sm:w-auto min-w-0 bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 py-1 text-xs text-slate-700 dark:text-slate-300 font-semibold h-9 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="date_desc">Date (Newest First)</option>
                <option value="date_asc">Date (Oldest First)</option>
                <option value="doc_asc">Doc Ref (Ascending)</option>
                <option value="doc_desc">Doc Ref (Descending)</option>
                <option value="portal_desc">Customer Order ID (CP... First)</option>
                <option value="portal_asc">Customer Order ID (A → Z)</option>
                <option value="party_asc">Party Name (A → Z)</option>
                <option value="amount_desc">Grand Total (Highest)</option>
                <option value="amount_asc">Grand Total (Lowest)</option>
              </SearchableSelect>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-slate-500 shrink-0">Show:</span>
              <SearchableSelect
                value={pageSize}
                onChange={(e) => { setPageSize(e.target.value); setCurrentPage(1); }}
                className="bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-2 py-1 text-xs text-slate-700 dark:text-slate-300 font-semibold h-9 focus:outline-none focus:ring-1 focus:ring-indigo-500 cursor-pointer"
              >
                <option value="ALL">All ({filteredOrders.length})</option>
                <option value="10">10</option>
                <option value="25">25</option>
                <option value="50">50</option>
              </SearchableSelect>
            </div>

            {/* Group by Document Flow Toggle */}
            <button
              type="button"
              onClick={() => setGroupByChain(prev => !prev)}
              className={`px-3 py-1 text-xs font-bold rounded-xl border transition-all h-9 flex items-center gap-1.5 cursor-pointer shadow-xs ${
                groupByChain
                  ? 'bg-indigo-600 text-white border-indigo-700 shadow-indigo-600/20'
                  : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
              }`}
              title="Group connected transaction documents (Quotation → Order → Invoice) together"
            >
              <GitFork className="w-3.5 h-3.5" />
              <span>Group by Flow</span>
              {groupByChain ? (
                <span className="w-2 h-2 rounded-full bg-emerald-300 animate-pulse" />
              ) : (
                <span className="text-[10px] font-mono text-slate-400">
                  ({filteredOrders.filter(o => o.documentChain && o.documentChain.length > 1).length})
                </span>
              )}
            </button>

            {/* GST / Tax Columns On & Off Toggle */}
            <button
              type="button"
              onClick={() => setShowTaxCols(prev => !prev)}
              aria-pressed={showTaxCols}
              className={`px-2.5 py-1 text-xs font-bold rounded-xl border transition-all h-9 inline-flex items-center gap-1.5 cursor-pointer shadow-xs ${
                showTaxCols
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-400 dark:border-emerald-700 text-emerald-700 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-indigo-400'
              }`}
              title={showTaxCols ? 'Hide Without GST and GST Amount columns' : 'Show Without GST and GST Amount columns'}
            >
              <Eye className="w-3.5 h-3.5 shrink-0" />
              <span>GST / Tax</span>
              <span className="inline-flex items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[10px] font-extrabold leading-none">
                <span className={`px-1.5 py-0.5 rounded-md transition-colors ${showTaxCols ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-500 dark:text-slate-400'}`}>
                  On
                </span>
                <span className={`px-1.5 py-0.5 rounded-md transition-colors ${!showTaxCols ? 'bg-slate-700 dark:bg-slate-200 text-white dark:text-slate-900 shadow-xs' : 'text-slate-500 dark:text-slate-400'}`}>
                  Off
                </span>
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* ── ORDERS TABLE & MOBILE CARDS: DISTINCT COMMERCIAL BADGES & ACTIONS ── */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-hidden">
        {/* Mobile & Tablet Card List (< lg) */}
        <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {loading ? (
            <div className="px-4 py-12 text-center text-slate-400">Loading sales records...</div>
          ) : fetchError ? (
            <div className="px-4 py-10 text-center space-y-2">
              <div className="text-rose-600 dark:text-rose-400 font-bold flex items-center justify-center gap-1.5">
                <AlertTriangle className="w-4 h-4" />
                <span>Failed to load sales orders</span>
              </div>
              <p className="text-slate-500 text-xs">{fetchError}</p>
              <Button type="button" size="sm" variant="outline" onClick={() => fetchSales(false)} className="text-xs font-bold">
                <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                Retry
              </Button>
            </div>
          ) : filteredOrders.length === 0 ? (
            <div className="px-4 py-12 text-center text-slate-400">No records found matching criteria.</div>
          ) : groupByChain ? (
            groupedChains.length === 0 ? (
              <div className="px-4 py-12 text-center text-slate-400">No linked flow groups found matching criteria.</div>
            ) : (
              groupedChains.map((grp) => (
                <div key={grp.rootOrderId} className="divide-y divide-slate-100 dark:divide-slate-800">
                  {grp.orders.length > 1 && (
                    <div className="bg-gradient-to-r from-indigo-50/90 via-purple-50/70 to-slate-100/90 dark:from-indigo-950/60 dark:via-purple-950/40 dark:to-slate-900 px-2.5 sm:px-3.5 py-2 border-t border-b border-indigo-200 dark:border-indigo-800 space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-black bg-indigo-600 text-white shadow-xs shrink-0">
                            <GitFork className="w-2.5 h-2.5" />
                            Linked Flow
                          </span>
                          {getCustomerOrderId(grp.orders[0]) && renderCustomerOrderBadge(grp.orders[0], true)}
                          <span className="font-mono font-bold text-[10.5px] text-indigo-950 dark:text-indigo-200 break-all">
                            {grp.chainSummary}
                          </span>
                        </div>
                        <span className="font-mono font-black text-[11px] text-slate-900 dark:text-white shrink-0">
                          Total: ₹{grp.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[10px] text-slate-600 dark:text-slate-400 font-semibold break-words">
                          {grp.customerName} • {grp.orders.length} Documents in Chain
                        </span>
                        <button
                          type="button"
                          onClick={() => openDocumentFlowModal(grp.orders[0])}
                          className="px-2 py-1 text-[10px] font-bold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1 shadow-xs cursor-pointer transition-colors shrink-0 whitespace-nowrap"
                        >
                          <History className="w-2.5 h-2.5" />
                          <span>History</span>
                        </button>
                      </div>
                    </div>
                  )}
                  {grp.orders.map(order => renderMobileOrderCard(order, false))}
                </div>
              ))
            )
          ) : (
            paginatedOrders.map(order => renderMobileOrderCard(order, true))
          )}
        </div>

        {/* Desktop Table (>= lg) */}
        <div className="hidden lg:block w-full overflow-x-auto text-[11px]">
          <table className={`w-full text-[11px] text-left table-fixed ${showTaxCols ? 'min-w-[1080px]' : 'min-w-[940px]'}`}>
            <thead className="bg-slate-50 dark:bg-slate-950 text-slate-500 dark:text-slate-400 font-bold border-b border-slate-200 dark:border-slate-800 uppercase tracking-wider text-[10px]">
              <tr>
                <th className={`px-1.5 py-2 text-left cursor-pointer group ${showTaxCols ? 'w-[7%]' : 'w-[8%]'}`} onClick={() => handleToggleSort('date')}>
                  <div className="flex items-center gap-1">
                    <span>Date</span>
                    {getSortIcon('date')}
                  </div>
                </th>
                <th className={`px-1.5 py-2 cursor-pointer group text-left ${showTaxCols ? 'w-[11%]' : 'w-[13%]'}`} onClick={() => handleToggleSort('doc')}>
                  <div className="flex items-center gap-1">
                    <span>Doc Ref</span>
                    {getSortIcon('doc')}
                  </div>
                </th>
                <th className={`px-1.5 py-2 cursor-pointer group text-left ${showTaxCols ? 'w-[13%]' : 'w-[14%]'}`} onClick={() => handleToggleSort('portal')}>
                  <div className="flex items-center gap-1">
                    <span className="truncate">Customer Order ID</span>
                    {getSortIcon('portal')}
                  </div>
                </th>
                <th className={`px-1.5 py-2 cursor-pointer group text-left ${showTaxCols ? 'w-[14%]' : 'w-[16%]'}`} onClick={() => handleToggleSort('party')}>
                  <div className="flex items-center gap-1">
                    <span>Customer Details</span>
                    {getSortIcon('party')}
                  </div>
                </th>
                <th className={`px-1.5 py-2 text-center cursor-pointer group ${showTaxCols ? 'w-[8%]' : 'w-[9%]'}`} onClick={() => handleToggleSort('payment')}>
                  <div className="flex items-center justify-center gap-1">
                    <span>Payment</span>
                    {getSortIcon('payment')}
                  </div>
                </th>
                {showTaxCols && (
                  <>
                    <th className="px-1.5 py-2 text-right w-[8%]">Without GST</th>
                    <th className="px-1.5 py-2 text-right w-[7%]">GST Amt</th>
                  </>
                )}
                <th className={`px-2 py-2 text-right cursor-pointer group ${showTaxCols ? 'w-[9%]' : 'w-[10%]'}`} onClick={() => handleToggleSort('amount')}>
                  <div className="flex items-center justify-end gap-1">
                    <span>Total Amount</span>
                    {getSortIcon('amount')}
                  </div>
                </th>
                <th className={`px-1.5 py-2 text-center ${showTaxCols ? 'w-[8%]' : 'w-[10%]'}`}>Fulfillment</th>
                <th className={`px-1.5 py-2 text-center ${showTaxCols ? 'w-[15%]' : 'w-[20%]'}`}>Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={desktopColCount} className="px-4 py-12 text-center text-slate-400">Loading sales records...</td>
                </tr>
              ) : fetchError ? (
                <tr>
                  <td colSpan={desktopColCount} className="px-4 py-10 text-center space-y-2">
                    <div className="text-rose-600 dark:text-rose-400 font-bold flex items-center justify-center gap-1.5">
                      <AlertTriangle className="w-4 h-4" />
                      <span>Failed to load sales orders: {fetchError}</span>
                    </div>
                    <div>
                      <Button type="button" size="sm" variant="outline" onClick={() => fetchSales(false)} className="text-xs font-bold">
                        <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                        Retry Loading Orders
                      </Button>
                    </div>
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={desktopColCount} className="px-4 py-12 text-center text-slate-400">No records found matching criteria.</td>
                </tr>
              ) : groupByChain ? (
                groupedChains.length === 0 ? (
                  <tr>
                    <td colSpan={desktopColCount} className="px-4 py-12 text-center text-slate-400">No linked flow groups found matching criteria.</td>
                  </tr>
                ) : (
                  groupedChains.map((grp) => (
                    <React.Fragment key={grp.rootOrderId}>
                      {/* Flow Group Banner Header (only for multi-document chains so standalone orders never appear twice) */}
                      {grp.orders.length > 1 && (
                        <tr className="bg-gradient-to-r from-indigo-50/90 via-purple-50/70 to-slate-100/90 dark:from-indigo-950/60 dark:via-purple-950/40 dark:to-slate-900 border-t-2 border-b border-indigo-200 dark:border-indigo-800">
                          <td colSpan={desktopColCount} className="px-2.5 py-1.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1">
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[9.5px] font-black bg-indigo-600 text-white shadow-xs shrink-0">
                                  <GitFork className="w-2.5 h-2.5" />
                                  Linked Flow
                                </span>
                                {getCustomerOrderId(grp.orders[0]) && renderCustomerOrderBadge(grp.orders[0], true)}
                                <span className="font-mono font-bold text-[10.5px] text-indigo-950 dark:text-indigo-200 break-all">
                                  {grp.chainSummary}
                                </span>
                                <span className="text-[10px] text-slate-600 dark:text-slate-400 font-semibold break-words">
                                  • {grp.customerName}
                                </span>
                                <span className="px-1.5 py-0.2 rounded-full text-[9.5px] font-bold bg-white dark:bg-slate-850 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 shrink-0">
                                  {grp.orders.length} Documents in Chain
                                </span>
                                <span className="font-mono font-black text-[10.5px] text-slate-900 dark:text-white shrink-0">
                                  Total: ₹{grp.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => openDocumentFlowModal(grp.orders[0])}
                                className="px-2 py-1 text-[10px] font-bold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white flex items-center gap-1 shadow-xs cursor-pointer transition-colors shrink-0 whitespace-nowrap"
                              >
                                <History className="w-2.5 h-2.5 shrink-0" />
                                <span>History</span>
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                      {/* Group's Document Rows */}
                      {grp.orders.map(order => renderDesktopOrderRow(order, false))}
                    </React.Fragment>
                  ))
                )
              ) : (
                paginatedOrders.map(order => renderDesktopOrderRow(order, true))
              )}
            </tbody>
            {!loading && !fetchError && visibleOrders.length > 0 && (
              <tfoot className="bg-slate-50/90 dark:bg-slate-950/60 border-t-2 border-indigo-200/80 dark:border-indigo-900/50 text-[10px] font-bold">
                <tr>
                  <td colSpan={4} className="py-2 px-2 text-slate-700 dark:text-slate-200">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="uppercase tracking-wider font-extrabold text-indigo-700 dark:text-indigo-300">
                        Page {displayPageNumber} Total ({pageTotals.count} {pageTotals.count === 1 ? 'Doc' : 'Docs'})
                      </span>
                      {!showTaxCols && (
                        <span className="font-mono text-[9.5px] text-slate-600 dark:text-slate-400">
                          Without GST {formatSalesINR(pageTotals.withoutGst)} + GST {formatSalesINR(pageTotals.gstAmount)}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="py-2 px-1.5 text-center font-mono text-[9.5px]">
                    <div className="text-emerald-600 dark:text-emerald-400 truncate">
                      Paid {formatSalesINR(pageTotals.paidAmount)}
                    </div>
                    {pageTotals.dueAmount > 0 && (
                      <div className="text-rose-600 dark:text-rose-400 truncate">
                        Due {formatSalesINR(pageTotals.dueAmount)}
                      </div>
                    )}
                  </td>
                  {showTaxCols && (
                    <>
                      <td className="py-2 px-1.5 text-right font-mono font-bold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                        {formatSalesINR(pageTotals.withoutGst)}
                      </td>
                      <td className="py-2 px-1.5 text-right font-mono font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">
                        +{formatSalesINR(pageTotals.gstAmount)}
                      </td>
                    </>
                  )}
                  <td className="py-2 px-2 text-right font-mono font-black text-slate-900 dark:text-white whitespace-nowrap">
                    {formatSalesINR(pageTotals.grandTotal)}
                  </td>
                  <td className="py-2 px-1.5 text-center text-[9.5px] font-extrabold text-slate-600 dark:text-slate-300">
                    {pageTotals.dueCount > 0 ? `${pageTotals.dueCount} Due` : 'All Settled'}
                  </td>
                  <td className="py-2 px-1.5 text-center text-[9.5px] font-mono text-teal-700 dark:text-teal-300">
                    {pageTotals.sampleCount > 0 ? `${pageTotals.sampleCount} Free Sample` : '—'}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>

        {/* Page-Wise Total Summary Bar (Visible across Mobile, Tablet & Desktop) */}
        {!loading && !fetchError && visibleOrders.length > 0 && (
          <div className="px-3 py-2 border-t border-slate-200 dark:border-slate-800 bg-indigo-50/40 dark:bg-indigo-950/20 flex flex-wrap items-center justify-between gap-2 text-[10.5px] font-semibold">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-slate-600 dark:text-slate-300">
              <span className="font-extrabold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
                Page {displayPageNumber} Total ({pageTotals.count} {pageTotals.count === 1 ? 'Doc' : 'Docs'}):
              </span>
              <span className="font-mono text-slate-700 dark:text-slate-200">
                Without GST <strong>{formatSalesINR(pageTotals.withoutGst)}</strong> + GST <strong>{formatSalesINR(pageTotals.gstAmount)}</strong> = <strong className="text-slate-900 dark:text-white">{formatSalesINR(pageTotals.grandTotal)}</strong>
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono">
              <span className="text-emerald-600 dark:text-emerald-400">
                Paid: <strong>{formatSalesINR(pageTotals.paidAmount)}</strong>
              </span>
              <span className="text-rose-600 dark:text-rose-400">
                Due: <strong>{formatSalesINR(pageTotals.dueAmount)}</strong> ({pageTotals.dueCount} {pageTotals.dueCount === 1 ? 'Doc' : 'Docs'})
              </span>
              {pageTotals.sampleCount > 0 && (
                <span className="text-teal-700 dark:text-teal-300">
                  Sample: <strong>{pageTotals.sampleCount}</strong>
                </span>
              )}
            </div>
          </div>
        )}

        {/* Footer info & Pagination Controls */}
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/20 dark:bg-slate-900/20 flex flex-col sm:flex-row justify-between items-center gap-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium order-2 sm:order-1">
            {pageSize === 'ALL'
              ? `Displaying all ${filteredOrders.length} transaction records`
              : `Showing ${(currentPage - 1) * Number(pageSize) + 1} to ${Math.min(currentPage * Number(pageSize), filteredOrders.length)} of ${filteredOrders.length} entries`
            }
          </div>

          {pageSize !== 'ALL' && totalPages > 1 && (
            <div className="order-1 sm:order-2">
              <Pagination 
                currentPage={currentPage} 
                totalPages={totalPages} 
                onPageChange={setCurrentPage} 
              />
            </div>
          )}

          <div className="text-xs text-slate-400 font-medium order-3">
            Total records: {filteredOrders.length}
          </div>
        </div>
      </div>

      {/* SAP Document Flow & Lifecycle Audit History Modal */}
      <DocumentFlowModal
        isOpen={flowModalState.isOpen}
        onClose={() => setFlowModalState({ isOpen: false, orderId: null, docNo: '', order: null })}
        orderId={flowModalState.orderId || flowModalState.order?.id}
        initialDocNo={flowModalState.docNo || flowModalState.order?.docNo || flowModalState.order?.referenceNo}
        initialOrder={flowModalState.order}
        onNavigateOrder={(targetId) => {
          setSearchParams({ id: targetId });
        }}
      />
      <ShipmentTrackingModal
        isOpen={Boolean(trackingModalOrder)}
        onClose={() => setTrackingModalOrder(null)}
        order={trackingModalOrder}
        onSaved={handleTrackingSaved}
      />
      <PaymentStatusEditModal
        isOpen={Boolean(paymentEditOrder)}
        onClose={() => setPaymentEditOrder(null)}
        order={paymentEditOrder}
        customerOrderId={paymentEditOrder ? getCustomerOrderId(paymentEditOrder) : ''}
        onSaved={handlePaymentEditSaved}
      />

      {/* Product Price Management & History Intelligence Modal */}
      <ProductPriceHistoryModal
        isOpen={!!priceHistoryModalProduct}
        product={priceHistoryModalProduct}
        onClose={() => setPriceHistoryModalProduct(null)}
      />

      {/* Deleted Quotations & Sales Orders Audit File Viewer Modal */}
      {deletedAuditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-2 sm:p-4">
          <div className="w-full max-w-5xl max-h-[90vh] flex flex-col bg-white dark:bg-slate-950 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-rose-50/80 via-slate-50 to-white dark:from-rose-950/30 dark:via-slate-900 dark:to-slate-950 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="p-1.5 rounded-lg bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
                    <ShieldAlert className="w-4 h-4" />
                  </span>
                  <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white">
                    Deleted Quotations & Sales Orders Audit Trail
                  </h2>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                    {deletedAuditMeta.total} Record{deletedAuditMeta.total === 1 ? '' : 's'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  Audit File: <span className="font-mono text-slate-700 dark:text-slate-300">{deletedAuditMeta.auditFilePath || 'apps/backend/audit/deleted-sales-orders.jsonl'}</span>
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => fetchDeletedAudit({ type: deletedAuditFilter, search: deletedAuditSearch })}
                  disabled={loadingDeletedAudit}
                  className="h-8 px-2.5 text-xs font-bold rounded-lg border-slate-200 dark:border-slate-800 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loadingDeletedAudit ? 'animate-spin' : ''}`} />
                  Refresh
                </Button>
                <button
                  type="button"
                  onClick={() => setDeletedAuditModalOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                  aria-label="Close deleted audit modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="px-4 sm:px-6 py-2.5 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-900/50 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                {['ALL', 'Quotation', 'Sales Order'].map((t) => {
                  const active = deletedAuditFilter === t;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setDeletedAuditFilter(t);
                        fetchDeletedAudit({ type: t, search: deletedAuditSearch });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                        active
                          ? 'bg-rose-600 text-white shadow-xs'
                          : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {t === 'ALL' ? 'All Deleted Docs' : `${t}s`}
                    </button>
                  );
                })}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  fetchDeletedAudit({ type: deletedAuditFilter, search: deletedAuditSearch });
                }}
                className="flex items-center gap-1.5 flex-1 sm:max-w-xs"
              >
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    value={deletedAuditSearch}
                    onChange={(e) => setDeletedAuditSearch(e.target.value)}
                    placeholder="Search doc no, customer, user..."
                    className="h-8 pl-8 pr-2 text-xs bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 rounded-lg"
                  />
                </div>
                <Button type="submit" size="sm" className="h-8 px-2.5 text-xs font-bold bg-slate-800 hover:bg-slate-900 dark:bg-indigo-600 dark:hover:bg-indigo-700 text-white rounded-lg cursor-pointer">
                  Filter
                </Button>
              </form>
            </div>

            {/* Records Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3 bg-slate-50/40 dark:bg-slate-950">
              {loadingDeletedAudit ? (
                <div className="py-14 flex flex-col items-center justify-center text-slate-400 gap-2">
                  <Loader2 className="w-6 h-6 animate-spin text-rose-500" />
                  <span className="text-xs font-semibold">Reading deleted-sales-orders audit file...</span>
                </div>
              ) : deletedAuditRecords.length === 0 ? (
                <div className="py-14 flex flex-col items-center justify-center text-center text-slate-400 gap-2">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500/70" />
                  <div className="text-sm font-bold text-slate-700 dark:text-slate-300">No Deleted Quotations or Sales Orders Found</div>
                  <p className="text-xs max-w-md">
                    Whenever an eligible Quotation or Sales Order is deleted, a complete immutable snapshot, stock impact summary, and operator trail are recorded here and in the disk audit file.
                  </p>
                </div>
              ) : (
                deletedAuditRecords.map((rec) => {
                  const snap = rec.recordSnapshot || {};
                  const snapItems = Array.isArray(snap.items) ? snap.items : [];
                  const impact = rec.stockImpact || {};
                  const isQuoteDoc = String(rec.documentType || snap.type || '').toUpperCase() === 'QUOTATION';
                  return (
                    <div
                      key={rec.auditId || `${rec.orderId}-${rec.deletedAtIso}`}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/90 p-3.5 space-y-2.5 shadow-2xs"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`px-2 py-0.5 rounded-md text-[10px] font-black uppercase ${
                              isQuoteDoc
                                ? 'bg-purple-100 text-purple-800 dark:bg-purple-950/60 dark:text-purple-300'
                                : 'bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300'
                            }`}>
                              {rec.documentType || snap.type || 'Sales Order'}
                            </span>
                            <span className="font-mono font-black text-xs sm:text-sm text-slate-900 dark:text-white">
                              {rec.docNo || snap.docNo || rec.referenceNo}
                            </span>
                            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300 truncate">
                              • {rec.customerName || snap.customerName || 'Customer'}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10.5px] text-slate-500 dark:text-slate-400">
                            <span className="flex items-center gap-1">
                              <Clock className="w-3 h-3" /> {rec.deletedAtIst || rec.deletedAtIso}
                            </span>
                            <span>
                              Deleted By: <strong className="text-slate-700 dark:text-slate-200">{rec.deletedBy?.name || 'Admin'}</strong> ({rec.deletedBy?.role || 'USER'})
                            </span>
                            <span className="font-mono">IP: {rec.ipAddress || '—'}</span>
                            <span className="font-mono text-slate-400">{rec.auditId}</span>
                          </div>
                        </div>
                        <div className="text-right shrink-0">
                          <div className="font-mono font-black text-sm text-slate-900 dark:text-white">
                            ₹{Number(rec.grandTotal ?? snap.grandTotal ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                          </div>
                          <div className="flex items-center justify-end gap-1.5 mt-1 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800 text-[10px] font-bold">
                              Waiting Removed: {Number(impact.waitingQtyRemoved || 0)}
                            </span>
                            {Number(impact.reservedQtyReleased || 0) > 0 && (
                              <span className="px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold">
                                Stock Released: {Number(impact.reservedQtyReleased || 0)}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {rec.reason && (
                        <div className="text-[11px] bg-rose-50/70 dark:bg-rose-950/30 border border-rose-200/80 dark:border-rose-900/60 text-rose-800 dark:text-rose-200 px-2.5 py-1.5 rounded-lg">
                          <strong>Reason:</strong> {rec.reason}
                        </div>
                      )}

                      {snapItems.length > 0 && (
                        <div className="overflow-x-auto border border-slate-100 dark:border-slate-800 rounded-lg">
                          <table className="w-full text-left text-[11px]">
                            <thead className="bg-slate-50 dark:bg-slate-800/60 text-slate-500 dark:text-slate-400">
                              <tr>
                                <th className="px-2.5 py-1.5 font-bold">Code / Item</th>
                                <th className="px-2.5 py-1.5 font-bold text-right">Ordered Qty</th>
                                <th className="px-2.5 py-1.5 font-bold text-right">Reserved Released</th>
                                <th className="px-2.5 py-1.5 font-bold text-right">Rate</th>
                                <th className="px-2.5 py-1.5 font-bold text-right">Subtotal</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {snapItems.map((it, idx) => (
                                <tr key={it.id || idx} className="text-slate-700 dark:text-slate-300">
                                  <td className="px-2.5 py-1">
                                    {it.productCode ? <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 mr-1.5">{it.productCode}</span> : null}
                                    <span>{it.productName || 'Item'}</span>
                                  </td>
                                  <td className="px-2.5 py-1 text-right font-mono">{Number(it.quantity || 0)} {it.uomName || 'pcs'}</td>
                                  <td className="px-2.5 py-1 text-right font-mono">{Number(it.reservedQty || 0)}</td>
                                  <td className="px-2.5 py-1 text-right font-mono">₹{Number(it.unitPrice || 0).toFixed(2)}</td>
                                  <td className="px-2.5 py-1 text-right font-mono font-semibold">₹{Number(it.subtotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
