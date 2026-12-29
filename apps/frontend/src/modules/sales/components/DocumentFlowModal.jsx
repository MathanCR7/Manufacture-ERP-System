import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  X, History, ArrowRight, CheckCircle2, Clock, Sparkles, FileText,
  Eye, ShoppingBag, AlertCircle, ShieldCheck, Truck, ExternalLink,
  Copy, Check, Hash, MapPin, Phone, Calendar
} from 'lucide-react';
import { api } from '@/lib/axios';

function formatFlowDate(dateVal) {
  if (!dateVal) return '—';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB');
}

function formatFlowTime(dateVal) {
  if (!dateVal) return '';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true });
}

function formatFlowDateTime(dateVal) {
  if (!dateVal) return '—';
  const datePart = formatFlowDate(dateVal);
  const timePart = formatFlowTime(dateVal);
  return timePart ? `${datePart} • ${timePart}` : datePart;
}

export default function DocumentFlowModal({ isOpen, onClose, orderId, initialDocNo, initialOrder, onNavigateOrder }) {
  const navigate = useNavigate();
  const effectiveOrderId = orderId || initialOrder?.id;
  const effectiveDocNo = initialDocNo || initialOrder?.docNo || initialOrder?.referenceNo;
  const [loading, setLoading] = useState(true);
  const [flowData, setFlowData] = useState(null);
  const [error, setError] = useState(null);
  const [copiedKey, setCopiedKey] = useState(null);

  const handleCopy = async (text, key) => {
    try {
      await navigator.clipboard.writeText(String(text || ''));
    } catch {
      // ignore clipboard errors
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
  };

  useEffect(() => {
    if (!isOpen || !effectiveOrderId) return undefined;

    let active = true;
    const loadFlow = async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.get(`/orders/${effectiveOrderId}/document-flow`);
        if (active) setFlowData(res.data);
      } catch (err) {
        console.error('Failed to load document flow:', err);
        if (active) {
          setError(err?.response?.data?.error || err.message || 'Could not load document conversion history.');
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    loadFlow();

    return () => {
      active = false;
    };
  }, [isOpen, effectiveOrderId]);

  if (!isOpen) return null;

  const missingIdError = !effectiveOrderId ? 'No document identifier provided to trace flow.' : null;
  const displayError = error || missingIdError;
  const isLoadingView = Boolean(effectiveOrderId) && loading;

  const getDocTypeLabel = (type) => (type === 'Invoice' ? 'Tax Invoice' : type);

  const getDocTypeIcon = (type) => {
    switch (type) {
      case 'Customer Order':
        return <ShoppingBag className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
      case 'Quotation':
        return <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400" />;
      case 'Sales Order':
        return <CheckCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
      case 'Invoice':
        return <FileText className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />;
      case 'Sample Order':
        return <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />;
      case 'POS':
        return <ShoppingBag className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />;
      default:
        return <FileText className="w-4 h-4 text-slate-500" />;
    }
  };

  const getDocTypeTheme = (type, isCurrent) => {
    if (isCurrent) {
      return {
        card: 'border-indigo-500 bg-indigo-50/60 dark:bg-indigo-950/40 shadow-md ring-2 ring-indigo-500/20',
        badge: 'bg-indigo-600 text-white'
      };
    }
    switch (type) {
      case 'Customer Order':
        return {
          card: 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/40 dark:bg-emerald-950/25 hover:border-emerald-500',
          badge: 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-700'
        };
      case 'Quotation':
        return {
          card: 'border-purple-200 dark:border-purple-850 bg-purple-50/30 dark:bg-purple-950/20 hover:border-purple-400',
          badge: 'bg-purple-100 dark:bg-purple-900/60 text-purple-800 dark:text-purple-300 border border-purple-300 dark:border-purple-700'
        };
      case 'Sales Order':
        return {
          card: 'border-blue-200 dark:border-blue-850 bg-blue-50/30 dark:bg-blue-950/20 hover:border-blue-400',
          badge: 'bg-blue-100 dark:bg-blue-900/60 text-blue-800 dark:text-blue-300 border border-blue-300 dark:border-blue-700'
        };
      case 'Invoice':
        return {
          card: 'border-indigo-200 dark:border-indigo-850 bg-indigo-50/30 dark:bg-indigo-950/20 hover:border-indigo-400',
          badge: 'bg-indigo-100 dark:bg-indigo-900/60 text-indigo-800 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700'
        };
      case 'Sample Order':
        return {
          card: 'border-teal-200 dark:border-teal-850 bg-teal-50/30 dark:bg-teal-950/20 hover:border-teal-400',
          badge: 'bg-teal-100 dark:bg-teal-900/60 text-teal-800 dark:text-teal-300 border border-teal-300 dark:border-teal-700'
        };
      default:
        return {
          card: 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900',
          badge: 'bg-slate-100 text-slate-700'
        };
    }
  };

  const handleOpenDoc = (docOrId, docType) => {
    const id = typeof docOrId === 'object' ? docOrId.id : docOrId;
    const type = typeof docOrId === 'object' ? docOrId.type : docType;
    const isDerived = typeof docOrId === 'object' && Boolean(docOrId.isDerivedPortalOrder);
    if (!id) return;
    onClose();
    if (type === 'Customer Order' && !isDerived) {
      navigate('/customer-portal-admin');
      return;
    }
    if (onNavigateOrder) {
      onNavigateOrder(id, typeof docOrId === 'object' ? docOrId : { id, type });
      return;
    }
    if (type === 'POS') {
      navigate(`/sales/billing?edit=${id}`);
    } else {
      navigate(`/sales/order?id=${id}`);
    }
  };

  const handleConvertToInvoice = (doc) => {
    onClose();
    navigate(`/sales/order?convertFrom=${doc.id}&mode=INVOICE`);
  };

  const docs = Array.isArray(flowData?.documents) ? flowData.documents : [];
  const timeline = Array.isArray(flowData?.timeline) ? flowData.timeline : [];
  const gridColsClass = docs.length <= 1 ? 'grid-cols-1' : docs.length === 2 ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1 md:grid-cols-3';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200">
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden">

        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-slate-50 via-white to-indigo-50/30 dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/30">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-600/20 shrink-0">
              <History className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-black text-slate-900 dark:text-white text-base">
                  Document Conversion History
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  {docs.length || 1} Linked Stage{(docs.length || 1) > 1 ? 's' : ''}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                {flowData?.chainSummary ? `Linked Flow: ${flowData.chainSummary}` : `Document Reference: ${effectiveDocNo || effectiveOrderId || 'Document'}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
          {isLoadingView ? (
            <div className="py-20 text-center space-y-3">
              <div className="w-10 h-10 border-3 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs font-bold text-slate-500">Loading conversion history & timestamps...</p>
            </div>
          ) : displayError ? (
            <div className="p-6 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 rounded-2xl text-center space-y-2">
              <AlertCircle className="w-8 h-8 text-rose-600 mx-auto" />
              <h4 className="font-bold text-rose-900 dark:text-rose-200 text-sm">Failed to Load History</h4>
              <p className="text-xs text-rose-700 dark:text-rose-300">{displayError}</p>
            </div>
          ) : docs.length === 0 ? (
            <div className="py-16 text-center text-slate-400">
              <FileText className="w-10 h-10 mx-auto text-slate-300 mb-2" />
              <p className="text-xs">No linked conversion history found for this document.</p>
            </div>
          ) : (
            <>
              {/* STAGE CARDS */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-400">
                    Document Lifecycle Stages ({docs.length})
                  </h4>
                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" /> Verified Conversion Chain
                  </span>
                </div>

                <div className={`grid ${gridColsClass} gap-3 relative`}>
                  {docs.map((doc, idx) => {
                    const theme = getDocTypeTheme(doc.type, doc.isCurrent);
                    const typeLabel = getDocTypeLabel(doc.type);
                    return (
                      <div key={doc.id} className="relative flex flex-col">
                        <div className={`p-4 rounded-2xl border transition-all flex flex-col justify-between h-full ${theme.card}`}>
                          <div>
                            {/* Card Top: Type & Step / Active Pill */}
                            <div className="flex items-center justify-between gap-1 mb-2">
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${theme.badge}`}>
                                {getDocTypeIcon(doc.type)}
                                {typeLabel}
                              </span>
                              {doc.isCurrent ? (
                                <span className="px-2 py-0.5 rounded-full text-[9px] font-black bg-indigo-600 text-white tracking-wider uppercase">
                                  Active Row
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold text-slate-400">
                                  Stage {idx + 1}
                                </span>
                              )}
                            </div>

                            {/* Doc Number & Customer */}
                            <div className="font-mono font-black text-slate-900 dark:text-white text-sm truncate" title={doc.docNo}>
                              {doc.docNo}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5" title={doc.customerName}>
                              {doc.customerName || 'Registered Client'}
                            </div>

                            {doc.convertedFromDocNo && (
                              <div className="mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold">
                                <ArrowRight className="w-2.5 h-2.5 shrink-0" />
                                <span>Converted from #{doc.convertedFromDocNo}</span>
                              </div>
                            )}

                            {/* Metadata with Date & Time */}
                            <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-1.5 text-xs">
                              <div className="flex items-center justify-between text-[11px] gap-2">
                                <span className="text-slate-400 shrink-0">
                                  {doc.convertedFromDocNo ? 'Converted At:' : 'Created At:'}
                                </span>
                                <span className="font-mono font-semibold text-slate-700 dark:text-slate-300 text-right">
                                  {formatFlowDateTime(doc.createdAt)}
                                </span>
                              </div>
                              {doc.convertedAt && doc.convertedToDocNo && (
                                <div className="flex items-center justify-between text-[11px] gap-2">
                                  <span className="text-slate-400 shrink-0">
                                    Converted to #{doc.convertedToDocNo}:
                                  </span>
                                  <span className="font-mono font-semibold text-purple-700 dark:text-purple-300 text-right">
                                    {formatFlowDateTime(doc.convertedAt)}
                                  </span>
                                </div>
                              )}
                              {doc.type !== 'Sample Order' && doc.orderMode !== 'SAMPLE' && (
                                <div className="flex items-center justify-between text-[11px]">
                                  <span className="text-slate-400">Total Value:</span>
                                  <span className="font-mono font-black text-slate-900 dark:text-white">
                                    ₹{Number(doc.grandTotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                                  </span>
                                </div>
                              )}
                              <div className="flex items-center justify-between text-[11px]">
                                <span className="text-slate-400">Status:</span>
                                <span className={`px-1.5 py-0.2 rounded text-[10px] font-bold ${
                                  doc.status === 'Converted'
                                    ? 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300'
                                    : doc.status === 'Delivered' || doc.status === 'Invoiced'
                                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300'
                                    : 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300'
                                }`}>
                                  {doc.status}
                                </span>
                              </div>
                              {doc.itemsCount > 0 && (
                                <div className="text-[10px] text-slate-400 mt-1">
                                  {doc.itemsCount} line item(s) included
                                </div>
                              )}
                            </div>
                          </div>

                          {/* View Document Button */}
                          <div className="mt-4 pt-2">
                            <button
                              type="button"
                              onClick={() => handleOpenDoc(doc)}
                              className="w-full py-2 px-3 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 transition-all shadow-xs cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View {typeLabel}</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* COURIER & SHIPMENT TRACKING DETAILS CARD */}
              {flowData?.shipmentTracking && (
                <div className="rounded-2xl border border-cyan-200 dark:border-cyan-800/80 bg-gradient-to-br from-cyan-50/80 via-sky-50/60 to-indigo-50/40 dark:from-cyan-950/35 dark:via-sky-950/25 dark:to-indigo-950/20 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-600 to-sky-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                        <Truck className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="text-[10px] font-black uppercase tracking-wider text-cyan-700 dark:text-cyan-300">
                          Courier &amp; Shipment Tracking
                        </div>
                        <div className="text-sm font-black text-slate-900 dark:text-white">
                          {flowData.shipmentTracking.courierCompany}
                        </div>
                      </div>
                    </div>
                    {flowData.shipmentTracking.trackingUrl && (
                      <a
                        href={flowData.shipmentTracking.trackingUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="h-8 px-3 rounded-xl bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-700 hover:to-indigo-700 text-white text-[11px] font-bold inline-flex items-center gap-1.5 shadow-xs transition-all"
                      >
                        <span>Track on {flowData.shipmentTracking.courierCompany}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-xs">
                    <div className="rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[9.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                          <Hash className="w-2.5 h-2.5" /> AWB / Tracking No
                        </div>
                        <div className="font-mono font-black text-slate-900 dark:text-white truncate">
                          {flowData.shipmentTracking.awbNumber}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopy(flowData.shipmentTracking.awbNumber, 'awb')}
                        className="p-1 rounded-md hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-cyan-600 cursor-pointer shrink-0"
                        title="Copy AWB Number"
                      >
                        {copiedKey === 'awb' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                    {flowData.shipmentTracking.consignmentId && (
                      <div className="rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
                        <div className="text-[9.5px] font-bold uppercase text-slate-400">Consignment ID</div>
                        <div className="font-mono font-bold text-slate-900 dark:text-white truncate">
                          {flowData.shipmentTracking.consignmentId}
                        </div>
                      </div>
                    )}
                    {flowData.shipmentTracking.dispatchDate && (
                      <div className="rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
                        <div className="text-[9.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                          <Calendar className="w-2.5 h-2.5" /> Dispatch Date
                        </div>
                        <div className="font-mono font-bold text-slate-900 dark:text-white">
                          {flowData.shipmentTracking.dispatchDate}
                        </div>
                      </div>
                    )}
                    {flowData.shipmentTracking.expectedDeliveryDate && (
                      <div className="rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
                        <div className="text-[9.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                          <Calendar className="w-2.5 h-2.5" /> Expected Delivery
                        </div>
                        <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {flowData.shipmentTracking.expectedDeliveryDate}
                        </div>
                      </div>
                    )}
                    {flowData.shipmentTracking.destinationPincode && (
                      <div className="rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
                        <div className="text-[9.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                          <MapPin className="w-2.5 h-2.5" /> Destination Pincode
                        </div>
                        <div className="font-mono font-bold text-slate-900 dark:text-white">
                          {flowData.shipmentTracking.destinationPincode}
                        </div>
                      </div>
                    )}
                    {flowData.shipmentTracking.customerMobile && (
                      <div className="rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
                        <div className="text-[9.5px] font-bold uppercase text-slate-400 flex items-center gap-1">
                          <Phone className="w-2.5 h-2.5" /> Customer Mobile
                        </div>
                        <div className="font-mono font-bold text-slate-900 dark:text-white">
                          {flowData.shipmentTracking.customerMobile}
                        </div>
                      </div>
                    )}
                    {flowData.shipmentTracking.referenceDocNo && (
                      <div className="rounded-xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800 px-3 py-2">
                        <div className="text-[9.5px] font-bold uppercase text-slate-400">Order / Invoice No</div>
                        <div className="font-mono font-bold text-slate-900 dark:text-white truncate">
                          {flowData.shipmentTracking.referenceDocNo}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TIMELINE AUDIT TRAIL WITH DATE, TIME & VIEW BUTTON */}
              <div className="space-y-3 pt-2">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-400">
                  Conversion Timeline (Date & Time Log)
                </h4>

                <div className="bg-slate-50/60 dark:bg-slate-950/40 rounded-2xl p-4 border border-slate-200 dark:border-slate-800 space-y-3">
                  {timeline.map((event, eIdx) => (
                    <div key={`${event.docId}-${eIdx}`} className="flex items-start justify-between gap-3 pb-3 last:pb-0 border-b border-slate-200/70 dark:border-slate-800/70 last:border-none">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <div className={`w-7 h-7 rounded-full border flex items-center justify-center font-bold text-xs shrink-0 mt-0.5 ${
                          event.isCourierDispatch
                            ? 'bg-cyan-100 dark:bg-cyan-950/80 text-cyan-700 dark:text-cyan-300 border-cyan-300 dark:border-cyan-700'
                            : 'bg-indigo-100 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border-indigo-300 dark:border-indigo-700'
                        }`}>
                          {event.isCourierDispatch ? <Truck className="w-3.5 h-3.5" /> : event.step}
                        </div>
                        <div className="min-w-0 flex-1 text-xs">
                          <div className="flex items-center justify-between flex-wrap gap-2">
                            <span className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                              <span>{event.action}</span>
                              {!event.isCourierDispatch && (
                                <span className="font-mono text-indigo-600 dark:text-indigo-400 font-black">
                                  #{event.docNo}
                                </span>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10.5px] text-slate-600 dark:text-slate-300 font-mono font-semibold shrink-0">
                              <Clock className="w-3 h-3 text-indigo-500" />
                              {formatFlowDateTime(event.date || event.createdAt)}
                            </span>
                          </div>
                          {event.isCourierDispatch ? (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center flex-wrap gap-2">
                              <span>Courier: <strong>{event.status}</strong></span>
                              {event.consignmentId && <span>• Consignment: <strong className="font-mono">{event.consignmentId}</strong></span>}
                              {event.destinationPincode && <span>• Pincode: <strong className="font-mono">{event.destinationPincode}</strong></span>}
                              {event.expectedDeliveryDate && <span>• ETA: <strong className="font-mono">{event.expectedDeliveryDate}</strong></span>}
                            </div>
                          ) : (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center flex-wrap gap-2">
                              <span>Amount: ₹{Number(event.grandTotal || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                              <span>•</span>
                              <span>Status: {event.status}</span>
                              <span>•</span>
                              <span>Payment: {event.paymentStatus || 'PENDING'}</span>
                            </div>
                          )}
                        </div>
                      </div>
                      {event.isCourierDispatch && event.trackingUrl ? (
                        <a
                          href={event.trackingUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-700 text-white font-bold text-[11px] flex items-center gap-1 shrink-0 shadow-xs transition-colors"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Track</span>
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleOpenDoc({ id: event.docId, type: event.type, isDerivedPortalOrder: event.isDerivedPortalOrder })}
                          className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:bg-indigo-50 dark:hover:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold text-[11px] flex items-center gap-1 shrink-0 cursor-pointer shadow-xs transition-colors"
                        >
                          <Eye className="w-3 h-3" />
                          <span>View</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 flex items-center justify-between flex-wrap gap-2">
          <div className="text-xs text-slate-400">
            Origin Document: <span className="font-mono font-bold text-slate-600 dark:text-slate-300">{flowData?.chain?.[0]?.docNo || '-'}</span>
          </div>
          <div className="flex items-center gap-2">
            {docs.some(d => d.type === 'Sales Order') && !docs.some(d => d.type === 'Invoice') && (
              <button
                type="button"
                onClick={() => {
                  const soDoc = docs.find(d => d.type === 'Sales Order');
                  if (soDoc) handleConvertToInvoice(soDoc);
                }}
                className="px-3.5 py-2 text-xs font-bold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs cursor-pointer flex items-center gap-1.5 transition-all"
              >
                <ArrowRight className="w-3.5 h-3.5" /> Convert Order to Invoice
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-bold rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 transition-colors cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
