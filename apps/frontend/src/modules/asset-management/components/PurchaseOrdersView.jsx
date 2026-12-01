import React, { useState, useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import useAuthStore from '@/app/store/authStore';
import useCompanyStore from '@/app/store/companyStore';
import { format } from 'date-fns';
import DatePicker from '@/components/ui/DatePicker';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Plus, Search, ShoppingCart, CheckCircle2, X, Eye,
  ArrowLeft, Loader2, AlertTriangle, ChevronDown, Building2,
  FileText, Calendar, Package, Shield, Truck, Trash2, Printer, Download,
  ClipboardList, Info, Tag, Edit
} from 'lucide-react';
import Swal from 'sweetalert2';
import { jsPDF } from 'jspdf';
import QuickAddSupplierModal from '@/components/forms/QuickAddSupplierModal';
import Pagination from '@/components/ui/Pagination';
import UniversalUomSelect, { UNIVERSAL_UOM_STRING_LIST } from '@/components/ui/UniversalUomSelect';
import LineDiscountInput from './LineDiscountInput';
import {
  calcLineItemAmounts,
  getSavedItemBreakdown,
  getDocumentDiscountSummary,
  hydrateLineItemDiscount,
  allocateLegacyHeaderDiscount,
} from '../utils/assetLinePricing';
import AssetDraftBanner from './AssetDraftBanner';
import { readAssetDraft, useAssetFormDraft, useAssetPageSession } from '../utils/assetDraftStore';

const PO_DATE_FIELDS = ['poDate', 'deliveryDate'];


const GST_RATES = [0, 5, 12, 18, 28];
const PAYMENT_MODES = ['Bank Transfer (NEFT)', 'Bank Transfer (RTGS)', 'Cheque', 'DD', 'Online Portal', 'Letter of Credit', 'Cash/Direct'];

const UOM_OPTIONS = UNIVERSAL_UOM_STRING_LIST;

const STATUS_STYLES = {
  Draft: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700',
  Approved: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400 border-emerald-200 dark:border-emerald-900/50',
  Sent: 'bg-blue-50 text-blue-700 dark:bg-blue-950/30 dark:text-blue-400 border-blue-200 dark:border-blue-900/50',
  'Partially Received': 'bg-amber-50 text-amber-700 dark:bg-amber-950/30 dark:text-amber-400 border-amber-200 dark:border-amber-900/50',
  Closed: 'bg-violet-50 text-violet-700 dark:bg-violet-950/30 dark:text-violet-400 border-violet-200 dark:border-violet-900/50',
  Cancelled: 'bg-rose-50 text-rose-700 dark:bg-rose-950/30 dark:text-rose-400 border-rose-200 dark:border-rose-900/50',
};

const CATEGORY_MAP = {
  'IT Equipment': { hsn: '8471', gst: 18 },
  'Machinery & Plant': { hsn: '8422', gst: 18 },
  'Furniture & Fixtures': { hsn: '9403', gst: 18 },
  'Vehicles': { hsn: '8703', gst: 28 },
  'Infrastructure': { hsn: '7308', gst: 18 },
  'Office Equipment': { hsn: '8472', gst: 18 },
  'Intangible Assets': { hsn: '9973', gst: 18 }
};

const DEPARTMENTS = ['IT', 'Manufacturing', 'Admin', 'Logistics', 'Finance', 'HR', 'Sales'];

// ─── Build per-rate tax breakdown (used by both modal and PDF) ────────────────
// Uses the stored per-item cgst/sgst/igst values (computed at save time from actual item gstRate)
// grouped by gstRate — this exactly matches the quotation page breakdown.
const buildTaxBreakdown = (po, companyGstin = null) => {
  const finalCompanyGstin = companyGstin || '33AABCL0702C1ZG';
  const companyStateCode = finalCompanyGstin.trim().substring(0, 2) || '33';
  const vendorGstin = po.vendorGstin || '';
  const vendorState = vendorGstin.trim().substring(0, 2);
  const isInterState = vendorState && companyStateCode ? (vendorState !== companyStateCode) : (po.isInterState !== undefined ? Boolean(po.isInterState) : false);
  const applyGst = po.applyGst !== undefined ? Boolean(po.applyGst) : true;
  
  let chargeGstStates = po.chargeGstStates || {};
  if (typeof chargeGstStates === 'string') {
    try {
      chargeGstStates = JSON.parse(chargeGstStates);
    } catch (e) {
      chargeGstStates = {};
    }
  }

  const getChargeGstApplied = (key) => {
    const state = chargeGstStates[key] || (key === 'freight' ? chargeGstStates['shippingCharges'] : null);
    if (!state) return false;
    return (state === true) || (state === 'true') || (state && (state.applied === true || state.applied === 'true'));
  };
  const getChargeRate = (key) => {
    const state = chargeGstStates[key] || (key === 'freight' ? chargeGstStates['shippingCharges'] : null);
    if (!state || typeof state !== 'object') return 18;
    return isInterState ? 18 : Number(state.rate !== undefined ? state.rate : 18);
  };

  const breakdown = {}; // { rate: { rate, gst, taxable, items: [], charges: [] } }

  if (applyGst) {
    // Use stored per-item gstRate + stored gstAmount (cgst+sgst or igst) for accuracy
    (po.items || []).forEach(item => {
      const rate = Number(item.gstRate || 18);
      const { taxableBase: base, gstAmount: storedGst } = getSavedItemBreakdown(item);
      if (base <= 0) return;

      // Use the stored tax amount if available, else calculate
      const gst = storedGst > 0 ? storedGst : (base * (rate / 100));

      if (!breakdown[rate]) breakdown[rate] = { rate, gst: 0, taxable: 0, items: [], charges: [] };
      breakdown[rate].taxable += base;
      breakdown[rate].gst += gst;
      breakdown[rate].items.push({
        description: item.itemDescription || 'Asset Item',
        taxable: base,
        gstRate: rate,
        gstAmount: gst,
        total: base + gst
      });
    });

    // Charges with GST
    const addChargeGst = (val, key, label) => {
      const numVal = Number(val || 0);
      if (numVal <= 0 || !getChargeGstApplied(key)) return;
      const rate = getChargeRate(key);
      const gst = numVal * (rate / 100);
      if (!breakdown[rate]) breakdown[rate] = { rate, gst: 0, taxable: 0, items: [], charges: [] };
      breakdown[rate].taxable += numVal;
      breakdown[rate].gst += gst;
      breakdown[rate].charges.push({
        label,
        taxable: numVal,
        gstRate: rate,
        gstAmount: gst,
        total: numVal + gst
      });
    };
    const freight = Number(po.freight || po.shippingCharges || 0);
    const loadingCharges = Number(po.loadingCharges || 0);
    const packingCharges = Number(po.packingCharges || 0);
    const insurance = Number(po.insurance || 0);
    const otherCharges = Number(po.otherCharges || 0);
    addChargeGst(freight, 'freight', 'Freight');
    addChargeGst(loadingCharges, 'loadingCharges', 'Loading & Unloading');
    addChargeGst(packingCharges, 'packingCharges', 'Packing Charges');
    addChargeGst(insurance, 'insurance', 'Insurance');
    addChargeGst(otherCharges, 'otherCharges', 'Other Charges');
  }

  // Generate rows sorted by rate
  const taxRows = [];
  Object.values(breakdown).sort((a, b) => a.rate - b.rate).forEach(tb => {
    if (isInterState) {
      taxRows.push({ label: `IGST @ ${tb.rate}%`, value: tb.gst, breakdown: tb });
    } else {
      const half = Number((tb.rate / 2).toFixed(2));
      taxRows.push({ label: `CGST @ ${half}%`, value: tb.gst / 2, breakdown: tb });
      taxRows.push({ label: `SGST @ ${half}%`, value: tb.gst / 2, breakdown: tb });
    }
  });

  const totalTaxable = (po.items || []).reduce((s, i) => s + getSavedItemBreakdown(i).taxableBase, 0);
  const totalGstFromRows = taxRows.reduce((s, r) => s + r.value, 0);
  return { taxRows, totalTaxable, totalGst: totalGstFromRows, isInterState, applyGst };
};


// ─── PDF Generator ────────────────────────────────────────────────────────────
const handleDownloadPOPDF = (po, shouldPrint = false, taxSettings = null) => {
  const storeCompany = useCompanyStore.getState().company || {};
  const companyName = taxSettings?.companyName || storeCompany.companyName || 'Company';
  const companyAddress = taxSettings?.companyAddress || storeCompany.companyAddress || 'Factory / Registered Office Address';
  const companyGstin = taxSettings?.companyGstin || storeCompany.companyGstin || '';
  const companyPan = taxSettings?.companyPan || storeCompany.companyPan || (companyGstin.length >= 12 ? companyGstin.substring(2, 12) : '');

  const doc = new jsPDF();
  const { taxRows, totalTaxable, isInterState, applyGst } = buildTaxBreakdown(po, companyGstin);
  const { grossSubtotal, lineDiscountTotal, legacyHeaderDiscount } = getDocumentDiscountSummary(po);
  const freight = Number(po.freight || po.shippingCharges || po.freightCharges || 0);
  const loadingCharges = Number(po.loadingCharges || 0);
  const unloadingCharges = Number(po.unloadingCharges || 0);
  const packingCharges = Number(po.packingCharges || 0);
  const insurance = Number(po.insurance || 0);
  const otherCharges = Number(po.otherCharges || 0);
  const tds = Number(po.tds || 0);
  const totalTaxAmt = taxRows.reduce((s, r) => s + r.value, 0);

  // For PDF we still keep legacy variables for use below
  let finalCgst = isInterState ? 0 : totalTaxAmt / 2;
  let finalSgst = isInterState ? 0 : totalTaxAmt / 2;
  let finalIgst = isInterState ? totalTaxAmt : 0;

  const preRoundTotal = totalTaxable + totalTaxAmt + freight + loadingCharges + unloadingCharges + packingCharges + insurance + otherCharges - legacyHeaderDiscount - tds;
  const grandTotal = po.grandTotal ? Number(po.grandTotal) : Math.round(preRoundTotal);
  const roundOff = po.roundOff !== undefined ? Number(po.roundOff) : (grandTotal - preRoundTotal);

  doc.setFillColor(79, 70, 229);
  doc.rect(0, 0, 210, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.setTextColor(30, 41, 59);
  doc.text('PURCHASE ORDER', 14, 25);
  doc.setFontSize(9);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 116, 139);
  doc.text(companyName.toUpperCase(), 14, 32);
  const companyAddressLines = doc.splitTextToSize(companyAddress, 80);
  doc.text(companyAddressLines, 14, 37);
  const addressBlockHeight = companyAddressLines.length * 4.5;
  doc.text(`GSTIN: ${companyGstin}`, 14, 38 + addressBlockHeight);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.text('ORDER DETAILS', 140, 25);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`PO No: ${po.poNo || 'N/A'}`, 140, 32);
  doc.text(`Date: ${po.poDate ? format(new Date(po.poDate), 'dd/MM/yyyy') : 'N/A'}`, 140, 37);
  doc.text(`Delivery Date: ${po.deliveryDate ? format(new Date(po.deliveryDate), 'dd/MM/yyyy') : '—'}`, 140, 42);
  doc.text(`Payment Mode: ${po.paymentMode || 'N/A'}`, 140, 47);
  doc.text(`Supplier Quote Ref: ${po.supplierQuoteRef || '—'}`, 140, 52);
  doc.setDrawColor(226, 232, 240);
  doc.line(14, 56, 196, 56);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(30, 41, 59);
  doc.text('VENDOR', 14, 63);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(po.vendorName || 'N/A', 14, 69);
  const addressLines = doc.splitTextToSize(po.vendorAddress || po.address || 'N/A', 80);
  doc.text(addressLines, 14, 74);
  const addressHeight = addressLines.length * 4.5;
  doc.text(`GSTIN: ${po.vendorGstin || 'N/A'}`, 14, 75 + addressHeight);
  doc.text(`PAN: ${po.vendorPan || 'N/A'}`, 14, 80 + addressHeight);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(30, 41, 59);
  doc.text('BUYER (BILL & SHIP TO)', 110, 63);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  doc.text(companyName.toUpperCase(), 110, 69);
  const shipAddressLines = doc.splitTextToSize(po.deliveryAddress || companyAddress, 80);
  doc.text(shipAddressLines, 110, 74);
  const shipHeight = shipAddressLines.length * 4.5;
  doc.text(`GSTIN: ${companyGstin}`, 110, 75 + shipHeight);
  doc.text(`PAN: ${companyPan}`, 110, 80 + shipHeight);
  const startY = Math.max(85 + addressHeight, 85 + shipHeight);
  doc.line(14, startY, 196, startY);
  let currentY = startY + 8;
  doc.setFillColor(79, 70, 229);
  doc.rect(14, currentY - 5, 182, 8, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text('Description', 16, currentY);
  doc.text('HSN/SAC', 66, currentY);
  doc.text('Qty', 94, currentY, { align: 'right' });
  doc.text('Rate', 115, currentY, { align: 'right' });
  doc.text('Disc', 135, currentY, { align: 'right' });
  doc.text('GST %', 153, currentY, { align: 'right' });
  doc.text('Total (INR)', 194, currentY, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(71, 85, 105);
  currentY += 9;
  po.items?.forEach((item, index) => {
    const saved = getSavedItemBreakdown(item);
    const descLines = doc.splitTextToSize(item.itemDescription || '', 48);
    const remarksLines = item.remarks ? doc.splitTextToSize(`Remarks: ${item.remarks}`, 48) : [];
    const descHeight = descLines.length * 4.5 + (remarksLines.length > 0 ? remarksLines.length * 3.5 + 1 : 0);
    const rowHeight = Math.max(descHeight, 8);
    if (currentY + rowHeight > 265) {
      doc.addPage();
      currentY = 20;
      doc.setFillColor(79, 70, 229);
      doc.rect(0, 0, 210, 8, 'F');
      doc.setFillColor(79, 70, 229);
      doc.rect(14, currentY - 5, 182, 8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(255, 255, 255);
      doc.text('Description', 16, currentY);
      doc.text('HSN/SAC', 66, currentY);
      doc.text('Qty', 94, currentY, { align: 'right' });
      doc.text('Rate', 115, currentY, { align: 'right' });
      doc.text('Disc', 135, currentY, { align: 'right' });
      doc.text('GST %', 153, currentY, { align: 'right' });
      doc.text('Total (INR)', 194, currentY, { align: 'right' });
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      currentY += 9;
    }
    if (index % 2 === 1) { doc.setFillColor(248, 250, 252); doc.rect(14, currentY - 5, 182, rowHeight, 'F'); }
    doc.setTextColor(30, 41, 59);
    doc.text(descLines, 16, currentY);
    if (remarksLines.length > 0) {
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(remarksLines, 16, currentY + descLines.length * 4.5 + 0.5);
      doc.setFontSize(8);
    }
    doc.setTextColor(71, 85, 105);
    doc.text(item.hsnSac || '—', 66, currentY);
    doc.text(String(item.quantity), 94, currentY, { align: 'right' });
    doc.text(Number(item.unitPrice).toLocaleString('en-IN', { minimumFractionDigits: 2 }), 115, currentY, { align: 'right' });
    doc.text(saved.discountAmount > 0 ? `-${saved.discountAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—', 135, currentY, { align: 'right' });
    doc.text(`${item.gstRate}%`, 153, currentY, { align: 'right' });
    doc.text(Number(saved.totalWithGst).toLocaleString('en-IN', { minimumFractionDigits: 2 }), 194, currentY, { align: 'right' });
    doc.setDrawColor(241, 245, 249);
    doc.line(14, currentY + rowHeight - 5, 196, currentY + rowHeight - 5);
    currentY += rowHeight;
  });
  doc.setDrawColor(203, 213, 225);
  doc.line(14, currentY - 2, 196, currentY - 2);
  currentY += 6;
  if (currentY + 60 > 265) { doc.addPage(); currentY = 20; doc.setFillColor(79, 70, 229); doc.rect(0, 0, 210, 8, 'F'); }
  const calcX = 126;
  const valX = 196;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  let offset = 0;
  if (lineDiscountTotal > 0) {
    doc.text('GROSS ITEMS SUBTOTAL:', calcX, currentY + offset);
    doc.text(grossSubtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 }), valX, currentY + offset, { align: 'right' });
    offset += 6;
    doc.text('LINE DISCOUNT (PRE-GST):', calcX, currentY + offset);
    doc.text(`-${lineDiscountTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, valX, currentY + offset, { align: 'right' });
    offset += 6;
  }
  doc.text('TAXABLE VALUE:', calcX, currentY + offset);
  doc.text(totalTaxable.toLocaleString('en-IN', { minimumFractionDigits: 2 }), valX, currentY + offset, { align: 'right' });
  offset += 6;

  // Grouped GST rows for PDF (displaying summed CGST, SGST, or IGST without per-rate suffix)
  if (applyGst && taxRows.length > 0) {
    if (isInterState) {
      const igstVal = taxRows.filter(r => r.label.toUpperCase().startsWith('IGST')).reduce((sum, r) => sum + r.value, 0);
      if (igstVal > 0) {
        if (currentY + offset > 265) { doc.addPage(); currentY = 20; offset = 0; doc.setFillColor(79, 70, 229); doc.rect(0, 0, 210, 8, 'F'); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(71, 85, 105); }
        doc.text('IGST:', calcX, currentY + offset);
        doc.text(igstVal.toLocaleString('en-IN', { minimumFractionDigits: 2 }), valX, currentY + offset, { align: 'right' });
        offset += 6;
      }
    } else {
      const cgstVal = taxRows.filter(r => r.label.toUpperCase().startsWith('CGST')).reduce((sum, r) => sum + r.value, 0);
      const sgstVal = taxRows.filter(r => r.label.toUpperCase().startsWith('SGST')).reduce((sum, r) => sum + r.value, 0);
      if (cgstVal > 0) {
        if (currentY + offset > 265) { doc.addPage(); currentY = 20; offset = 0; doc.setFillColor(79, 70, 229); doc.rect(0, 0, 210, 8, 'F'); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(71, 85, 105); }
        doc.text('CGST:', calcX, currentY + offset);
        doc.text(cgstVal.toLocaleString('en-IN', { minimumFractionDigits: 2 }), valX, currentY + offset, { align: 'right' });
        offset += 6;
      }
      if (sgstVal > 0) {
        if (currentY + offset > 265) { doc.addPage(); currentY = 20; offset = 0; doc.setFillColor(79, 70, 229); doc.rect(0, 0, 210, 8, 'F'); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(71, 85, 105); }
        doc.text('SGST:', calcX, currentY + offset);
        doc.text(sgstVal.toLocaleString('en-IN', { minimumFractionDigits: 2 }), valX, currentY + offset, { align: 'right' });
        offset += 6;
      }
    }
  } else if (!applyGst) {
    doc.text('GST (EXEMPTED):', calcX, currentY + offset);
    doc.text('0.00', valX, currentY + offset, { align: 'right' });
    offset += 6;
  }

  if (freight > 0) { doc.text('FREIGHT:', calcX, currentY + offset); doc.text(freight.toLocaleString('en-IN', { minimumFractionDigits: 2 }), valX, currentY + offset, { align: 'right' }); offset += 6; }
  const combinedLoading = loadingCharges + unloadingCharges;
  if (combinedLoading > 0) { doc.text('LOADING & UNLOADING:', calcX, currentY + offset); doc.text(combinedLoading.toLocaleString('en-IN', { minimumFractionDigits: 2 }), valX, currentY + offset, { align: 'right' }); offset += 6; }
  if (packingCharges > 0) { doc.text('PACKING:', calcX, currentY + offset); doc.text(packingCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 }), valX, currentY + offset, { align: 'right' }); offset += 6; }
  if (insurance > 0) { doc.text('INSURANCE:', calcX, currentY + offset); doc.text(insurance.toLocaleString('en-IN', { minimumFractionDigits: 2 }), valX, currentY + offset, { align: 'right' }); offset += 6; }
  if (otherCharges > 0) { doc.text('OTHER CHARGES:', calcX, currentY + offset); doc.text(otherCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 }), valX, currentY + offset, { align: 'right' }); offset += 6; }
  if (legacyHeaderDiscount > 0) { doc.text('DISCOUNT:', calcX, currentY + offset); doc.text(`-${legacyHeaderDiscount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, valX, currentY + offset, { align: 'right' }); offset += 6; }
  if (tds > 0) { doc.text('TDS DEDUCTION:', calcX, currentY + offset); doc.text(`-${tds.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, valX, currentY + offset, { align: 'right' }); offset += 6; }
  doc.text('ROUND OFF:', calcX, currentY + offset);
  doc.text((roundOff >= 0 ? '+' : '') + roundOff.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), valX, currentY + offset, { align: 'right' });
  offset += 4;
  doc.line(calcX, currentY + offset, 196, currentY + offset);
  offset += 6;
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(79, 70, 229);
  doc.text('GRAND TOTAL:', calcX, currentY + offset);
  doc.text(`Rs. ${grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`, valX, currentY + offset, { align: 'right' });

  // Page 2: General Terms and Conditions (GTC)
  const gtcText = po.termsAndConditions || po.termsBlock || '';
  if (gtcText) {
    doc.addPage();
    doc.setFillColor(79, 70, 229);
    doc.rect(0, 0, 210, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(30, 41, 59);
    doc.text('General Terms and Conditions (GTC)', 14, 20);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(71, 85, 105);

    const gtcLines = doc.splitTextToSize(gtcText, 174);
    let gtcY = 28;
    gtcLines.forEach(line => {
      if (gtcY > 265) {
        doc.addPage();
        doc.setFillColor(79, 70, 229);
        doc.rect(0, 0, 210, 8, 'F');
        gtcY = 20;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.5);
        doc.setTextColor(71, 85, 105);
      }
      doc.text(line, 18, gtcY);
      gtcY += 3.5;
    });

    // Signature boxes placing logic
    let sigY = gtcY + 10;
    if (sigY + 35 > 280) {
      doc.addPage();
      doc.setFillColor(79, 70, 229);
      doc.rect(0, 0, 210, 8, 'F');
      sigY = 20;
    }

    const vendorName = (po.vendorName || 'Supplier').toUpperCase();

    // Left Signature Box (Supplier)
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(250, 250, 250);
    doc.roundedRect(14, sigY, 86, 30, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(`For ${vendorName}`, 18, sigY + 5);

    // Embed supplier signature and seal inside the supplier box if available
    if (po.supplier?.signatureImage) {
      try {
        doc.addImage(po.supplier.signatureImage, 'PNG', 18, sigY + 7, 30, 12);
      } catch (err) {
        console.error('Failed to embed supplier signature in PO PDF:', err);
      }
    }
    if (po.supplier?.companySealImage) {
      try {
        doc.addImage(po.supplier.companySealImage, 'PNG', 56, sigY + 7, 30, 12);
      } catch (err) {
        console.error('Failed to embed supplier company seal in PO PDF:', err);
      }
    }

    doc.setDrawColor(203, 213, 225);
    doc.line(18, sigY + 22, 14 + 82, sigY + 22);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(148, 163, 184);
    doc.text('Authorized Signatory (Sign & Stamp)', 18, sigY + 26);

    // Right Signature Box (Buyer)
    const sig2X = 110;
    doc.setDrawColor(226, 232, 240);
    doc.setFillColor(250, 250, 250);
    doc.roundedRect(sig2X, sigY, 86, 30, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(`For ${companyName.toUpperCase()}`, sig2X + 4, sigY + 5);

    doc.setDrawColor(203, 213, 225);
    doc.line(sig2X + 4, sigY + 22, sig2X + 82, sigY + 22);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(148, 163, 184);
    doc.text('Authorized Signatory (with Company Seal)', sig2X + 4, sigY + 26);

    // Draw the "VERIFIED & APPROVED" seal stamp inside the buyer box
    doc.setDrawColor(79, 70, 229, 0.4);
    doc.setFillColor(245, 243, 255);
    doc.ellipse(sig2X + 86 - 16, sigY + 13, 12, 7, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.5);
    doc.setTextColor(79, 70, 229);
    doc.text('VERIFIED &', sig2X + 86 - 16, sigY + 12, { align: 'center' });
    doc.text('APPROVED', sig2X + 86 - 16, sigY + 15, { align: 'center' });
  }

  const dateStr = po.poDate ? format(new Date(po.poDate), 'yyyy-MM-dd') : format(new Date(), 'yyyy-MM-dd');
  const cleanVendorName = (po.vendorName || 'Vendor').replace(/[^a-zA-Z0-9]/g, '_');
  const filename = `PO-${dateStr}-${po.poNo || 'ORDER'}_${cleanVendorName}.pdf`;
  if (shouldPrint) {
    const pdfUrl = URL.createObjectURL(doc.output('blob'));
    window.open(pdfUrl, '_blank');
  } else {
    doc.save(filename);
  }
};

// ─── PO Detail Modal ──────────────────────────────────────────────────────────
function PODetailModal({ po, onClose }) {
  const { data: taxSettings } = useQuery({
    queryKey: ['tax-settings'],
    queryFn: () => api.get('/setup/tax').then(r => r.data),
  });

  const { taxRows, totalTaxable, applyGst, isInterState } = buildTaxBreakdown(po, taxSettings?.companyGstin);
  const { grossSubtotal, lineDiscountTotal, legacyHeaderDiscount } = getDocumentDiscountSummary(po);
  const totalTaxAmt = taxRows.reduce((s, r) => s + r.value, 0);
  const freight = Number(po.freight || po.shippingCharges || po.freightCharges || 0);
  const loadingCharges = Number(po.loadingCharges || 0);
  const unloadingCharges = Number(po.unloadingCharges || 0);
  const packingCharges = Number(po.packingCharges || 0);
  const insurance = Number(po.insurance || 0);
  const otherCharges = Number(po.otherCharges || 0);
  const tds = Number(po.tds || 0);
  const preRoundTotal = totalTaxable + totalTaxAmt + freight + loadingCharges + unloadingCharges + packingCharges + insurance + otherCharges - legacyHeaderDiscount - tds;
  const grandTotal = po.grandTotal ? Number(po.grandTotal) : Math.round(preRoundTotal);
  const roundOff = po.roundOff !== undefined ? Number(po.roundOff) : (grandTotal - preRoundTotal);
  const combinedLoading = loadingCharges + unloadingCharges;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4" onClick={onClose}>
      <div className="bg-white dark:bg-slate-900 w-full max-w-4xl rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200/60 dark:border-slate-800 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 bg-white dark:bg-slate-900 border-b border-slate-100 dark:border-slate-800 px-4 sm:px-6 py-3.5 sm:py-4 flex flex-wrap items-center justify-between gap-2 z-10 rounded-t-2xl sm:rounded-t-3xl">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white font-mono break-all">{po.poNo}</h2>
              <span className={`px-2.5 sm:px-3 py-0.5 sm:py-1 rounded-full text-xs font-bold border ${STATUS_STYLES[po.status] || STATUS_STYLES.Draft}`}>{po.status}</span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5 break-words">{po.vendorName} • {format(new Date(po.poDate), 'dd MMM yyyy')}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button variant="outline" size="sm" className="gap-1.5 h-8 rounded-lg text-xs border-indigo-200 dark:border-indigo-900 text-indigo-600 hover:text-indigo-700 bg-indigo-50/50" onClick={() => handleDownloadPOPDF(po, true, taxSettings)}>
              <Printer className="w-3.5 h-3.5" /> Print
            </Button>
            <Button variant="outline" size="sm" className="gap-1.5 h-8 rounded-lg text-xs border-indigo-200 dark:border-indigo-900 text-indigo-600 hover:text-indigo-700 bg-indigo-50/50" onClick={() => handleDownloadPOPDF(po, false, taxSettings)}>
              <Download className="w-3.5 h-3.5" /> PDF
            </Button>
            <button onClick={onClose} className="p-2 text-slate-400 hover:text-slate-700 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>
        <div className="p-4 sm:p-6 space-y-5 sm:space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3.5 sm:gap-4 text-sm bg-slate-50/50 dark:bg-slate-800/20 p-3.5 sm:p-4 rounded-2xl border border-slate-100 dark:border-slate-800/60">
            {[
              { label: 'Vendor', value: po.vendorName },
              { label: 'PR Reference', value: po.prNo || '—' },
              { label: 'Supplier Quote Ref', value: po.supplierQuoteRef || '—' },
              { label: 'GSTIN', value: po.vendorGstin || '—' },
              { label: 'PAN', value: po.vendorPan || '—' },
              { label: 'Payment Terms', value: po.paymentTerms },
              { label: 'Payment Mode', value: po.paymentMode || '—' },
              { label: 'Expected Delivery', value: po.deliveryDate ? format(new Date(po.deliveryDate), 'dd MMM yyyy') : '—' },
              { label: 'Delivery Address', value: po.deliveryAddress },
              { label: 'Currency', value: po.currency },
              { label: 'Supply Type', value: isInterState ? 'Inter-state (IGST)' : 'Intra-state (CGST + SGST)' },
              { label: 'GST Applied', value: applyGst ? 'Yes' : 'No' }
            ].map(({ label, value }) => (
              <div key={label} className="space-y-1">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">{label}</p>
                <p className="font-semibold text-slate-800 dark:text-slate-200 text-xs truncate" title={value}>{value}</p>
              </div>
            ))}
          </div>
          {po.items?.length > 0 && (
            <div className="space-y-3">
              {/* Mobile / Tablet Card View for PO Line Items */}
              <div className="lg:hidden space-y-2.5">
                {po.items.map((item, i) => {
                  const saved = getSavedItemBreakdown(item);
                  const gst = applyGst ? saved.gstAmount : 0;
                  return (
                    <div key={i} className="p-3.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/20 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-mono text-[10px] font-bold text-indigo-600 dark:text-indigo-400">#{i + 1}</span>
                          <p className="font-semibold text-slate-800 dark:text-slate-200 break-words">{item.itemDescription}</p>
                          {item.remarks && (
                            <p className="text-[11px] italic text-slate-500 dark:text-slate-400 mt-0.5 break-words">Remarks: {item.remarks}</p>
                          )}
                        </div>
                        <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">
                          ₹{(saved.taxableBase + gst).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500">
                        <div>HSN: <strong className="font-mono text-slate-700 dark:text-slate-300">{item.hsnSac || '—'}</strong></div>
                        <div>Qty: <strong className="text-slate-700 dark:text-slate-300">{item.quantity} {item.unit || 'Nos'}</strong></div>
                        <div>Rate: <strong className="font-mono text-slate-700 dark:text-slate-300">₹{Number(item.unitPrice).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong></div>
                        <div>Taxable: <strong className="font-mono text-slate-700 dark:text-slate-300">₹{saved.taxableBase.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong></div>
                        <div>GST ({item.gstRate}%): <strong className="font-mono text-slate-700 dark:text-slate-300">₹{gst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong></div>
                        {saved.discountAmount > 0 && (
                          <div className="text-rose-500">Disc: <strong className="font-mono">-₹{saved.discountAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</strong></div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs">
                  <div className="flex justify-between text-slate-600 dark:text-slate-300">
                    <span>Taxable Value:</span>
                    <span className="font-mono font-bold">₹{totalTaxable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                  </div>
                  {applyGst && taxRows.map((row, ri) => (
                    <div key={ri} className="flex justify-between text-indigo-600 dark:text-indigo-400">
                      <span>{row.label}:</span>
                      <span className="font-mono font-bold">₹{row.value.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                    </div>
                  ))}
                  {freight > 0 && <div className="flex justify-between text-slate-600 dark:text-slate-300"><span>Freight:</span><span className="font-mono font-bold">₹{freight.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>}
                  {combinedLoading > 0 && <div className="flex justify-between text-slate-600 dark:text-slate-300"><span>Loading & Unloading:</span><span className="font-mono font-bold">₹{combinedLoading.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>}
                  {packingCharges > 0 && <div className="flex justify-between text-slate-600 dark:text-slate-300"><span>Packing:</span><span className="font-mono font-bold">₹{packingCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>}
                  {insurance > 0 && <div className="flex justify-between text-slate-600 dark:text-slate-300"><span>Insurance:</span><span className="font-mono font-bold">₹{insurance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>}
                  {otherCharges > 0 && <div className="flex justify-between text-slate-600 dark:text-slate-300"><span>Other Charges:</span><span className="font-mono font-bold">₹{otherCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>}
                  {tds > 0 && <div className="flex justify-between text-amber-600"><span>TDS Deduction:</span><span className="font-mono font-bold">-₹{tds.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span></div>}
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 flex justify-between items-center font-black text-indigo-600 dark:text-indigo-400 text-sm">
                    <span>Grand Total:</span>
                    <span className="font-mono text-base">₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                  </div>
                </div>
              </div>
              <div className="hidden lg:block overflow-x-auto rounded-2xl border border-slate-200/80 dark:border-slate-800">
              <table className="w-full text-xs">
                <thead className="bg-indigo-900 dark:bg-indigo-950 text-white">
                  <tr>
                    {['#', 'Description', 'HSN/SAC', 'Qty', 'Unit', 'Rate (₹)', 'Discount', 'Taxable (₹)', 'GST%', applyGst ? (isInterState ? 'IGST' : 'CGST') : 'CGST', applyGst ? (isInterState ? '—' : 'SGST') : 'SGST', 'Total (₹)'].map(h => (
                      <th key={h} className="px-3 py-3 text-left font-bold uppercase tracking-wider text-[10px] text-indigo-100">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {po.items.map((item, i) => {
                    const saved = getSavedItemBreakdown(item);
                    const gst = applyGst ? saved.gstAmount : 0;
                    return (
                      <tr key={i} className={`transition-colors ${i % 2 === 0 ? 'bg-white dark:bg-slate-900/40' : 'bg-slate-50/40 dark:bg-slate-800/10'} hover:bg-slate-100/50 dark:hover:bg-slate-800/30`}>
                        <td className="px-3 py-3 text-slate-400">{i + 1}</td>
                        <td className="px-3 py-3 font-semibold text-slate-800 dark:text-slate-200">
                          {item.itemDescription}
                          {item.remarks && (
                            <p className="text-[11px] font-normal italic text-slate-500 dark:text-slate-400 mt-0.5">
                              Remarks: {item.remarks}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-3 font-mono text-slate-500">{item.hsnSac || '—'}</td>
                        <td className="px-3 py-3 font-medium text-slate-650 dark:text-slate-400">{item.quantity}</td>
                        <td className="px-3 py-3 text-slate-600 dark:text-slate-400">{item.unit || 'Nos'}</td>
                        <td className="px-3 py-3 text-slate-700 dark:text-slate-300">₹{Number(item.unitPrice).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                        <td className="px-3 py-3 font-mono">
                          {saved.discountAmount > 0 ? (
                            <span className="text-rose-500 font-semibold">
                              -₹{saved.discountAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                              <span className="block text-[10px] text-rose-400">({Number(saved.discountPercent.toFixed(2))}%)</span>
                            </span>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="px-3 py-3 font-mono font-semibold text-slate-700 dark:text-slate-300">
                          ₹{saved.taxableBase.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                        <td className="px-3 py-3 text-slate-700 dark:text-slate-300">{item.gstRate}%</td>
                        <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                          ₹{applyGst ? (isInterState ? gst : gst / 2).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '0.00'}
                        </td>
                        <td className="px-3 py-3 text-slate-600 dark:text-slate-400">
                          {applyGst ? (isInterState ? '—' : `₹${(gst / 2).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`) : '₹0.00'}
                        </td>
                        <td className="px-3 py-3 font-bold text-slate-900 dark:text-white">
                          ₹{(saved.taxableBase + gst).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="bg-slate-50 dark:bg-slate-800/60 border-t border-slate-200 dark:border-slate-700">
                  {lineDiscountTotal > 0 && (
                    <>
                      <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-slate-500 text-xs">Gross Items Subtotal:</td><td className="px-3 py-2 font-bold text-slate-700 dark:text-slate-300">₹{grossSubtotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>
                      <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-rose-500 text-xs">Line Discount (Pre-GST):</td><td className="px-3 py-2 font-bold text-rose-600">-₹{lineDiscountTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>
                    </>
                  )}
                  <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-slate-500 text-xs">Taxable Value:</td><td className="px-3 py-2 font-bold text-slate-900 dark:text-white">₹{totalTaxable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>
                  {applyGst && taxRows.length > 0 ? taxRows.map((row, ri) => {
                    const hasBreakdown = row.breakdown && (row.breakdown.items.length > 0 || row.breakdown.charges.length > 0);
                    return (
                      <tr key={ri}>
                        <td colSpan={11} className="px-3 py-2 text-right font-bold text-indigo-600 dark:text-indigo-400 text-xs relative z-10 hover:z-30">
                          <span className="inline-flex items-center gap-1 justify-end w-full relative group hover:z-50">
                            <span>{row.label}</span>
                            {hasBreakdown && (
                              <span className="inline-block relative">
                                <Info className="w-3.5 h-3.5 text-slate-400 hover:text-indigo-600 cursor-pointer transition-colors" />
                                <span className="opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 delay-100 absolute z-50 bottom-full mb-2 right-0 w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded-2xl shadow-xl p-4 text-xs text-slate-700 dark:text-slate-300 pointer-events-none text-left font-normal">
                                  <span className="font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1.5 mb-2 flex justify-between items-center flex-row">
                                    <span>GST Calculation Details</span>
                                    <span className="bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 px-1.5 py-0.5 rounded text-[10px] font-black">{row.breakdown.rate}% Rate Block</span>
                                  </span>
                                  <span className="space-y-2 block max-h-48 overflow-y-auto">
                                    {row.breakdown.items.length > 0 && (
                                      <span className="block">
                                        <span className="font-bold text-[10px] uppercase text-indigo-600 dark:text-indigo-400 tracking-wider mb-1 block">Line Items</span>
                                        <span className="space-y-1 block">
                                          {row.breakdown.items.map((it, idx) => (
                                            <span key={idx} className="flex justify-between items-start border-b border-slate-50 dark:border-slate-800/40 pb-1">
                                              <span className="max-w-[180px] truncate font-medium block" title={it.description}>{it.description}</span>
                                              <span className="text-right block">
                                                <span className="font-mono text-slate-800 dark:text-slate-200">₹{it.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                                                <span className="text-[10px] text-slate-400 block font-normal">+ {isInterState ? 'IGST' : 'CGST+SGST'}: ₹{it.gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                                              </span>
                                            </span>
                                          ))}
                                        </span>
                                      </span>
                                    )}
                                    {row.breakdown.charges.length > 0 && (
                                      <span className="pt-1 block">
                                        <span className="font-bold text-[10px] uppercase text-indigo-600 dark:text-indigo-400 tracking-wider mb-1 block">Taxable Charges</span>
                                        <span className="space-y-1 block">
                                          {row.breakdown.charges.map((ch, idx) => (
                                            <span key={idx} className="flex justify-between items-start border-b border-slate-50 dark:border-slate-800/40 pb-1">
                                              <span className="font-medium block">{ch.label}</span>
                                              <span className="text-right block">
                                                <span className="font-mono text-slate-800 dark:text-slate-200">₹{ch.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                                                <span className="text-[10px] text-slate-400 block font-normal">+ GST: ₹{ch.gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                                              </span>
                                            </span>
                                          ))}
                                        </span>
                                      </span>
                                    )}
                                  </span>
                                  <span className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between font-bold text-slate-900 dark:text-white block flex-row">
                                    <span>Total Taxable ({row.breakdown.rate}%)</span>
                                    <span className="font-mono">₹{row.breakdown.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                                  </span>
                                  <span className="mt-1 flex justify-between font-bold text-indigo-600 dark:text-indigo-400 block flex-row">
                                    <span>Total GST ({row.breakdown.rate}%)</span>
                                    <span className="font-mono">₹{row.breakdown.gst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                                  </span>
                                </span>
                              </span>
                            )}
                          </span>
                        </td>
                        <td className="px-3 py-2 font-bold text-slate-900 dark:text-white">₹{row.value.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                      </tr>
                    );
                  }) : !applyGst && (
                    <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-slate-500 text-xs">GST (Exempted):</td><td className="px-3 py-2 font-bold text-slate-500 dark:text-slate-400">₹0.00</td></tr>
                  )}
                  {freight > 0 && <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-slate-500 text-xs">Freight:</td><td className="px-3 py-2 font-bold text-slate-900 dark:text-white">₹{freight.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>}
                  {combinedLoading > 0 && <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-slate-500 text-xs">Loading & Unloading:</td><td className="px-3 py-2 font-bold text-slate-900 dark:text-white">₹{combinedLoading.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>}
                  {packingCharges > 0 && <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-slate-500 text-xs">Packing Charges:</td><td className="px-3 py-2 font-bold text-slate-900 dark:text-white">₹{packingCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>}
                  {insurance > 0 && <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-slate-500 text-xs">Insurance:</td><td className="px-3 py-2 font-bold text-slate-900 dark:text-white">₹{insurance.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>}
                  {otherCharges > 0 && <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-slate-500 text-xs">Other Charges:</td><td className="px-3 py-2 font-bold text-slate-900 dark:text-white">₹{otherCharges.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>}
                  {legacyHeaderDiscount > 0 && <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-rose-500 text-xs">Additional Header Discount (Legacy):</td><td className="px-3 py-2 font-bold text-rose-600">-₹{legacyHeaderDiscount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>}
                  {tds > 0 && <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-amber-500 text-xs">TDS Deduction:</td><td className="px-3 py-2 font-bold text-amber-600">-₹{tds.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>}
                  {roundOff !== 0 && <tr><td colSpan={11} className="px-3 py-2 text-right font-bold text-slate-500 text-xs">Round Off:</td><td className="px-3 py-2 font-bold text-slate-900 dark:text-white">{(roundOff >= 0 ? '+' : '')}₹{Math.abs(roundOff).toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td></tr>}
                  <tr className="border-t-2 border-slate-300 dark:border-slate-600 bg-indigo-50/50 dark:bg-indigo-950/20">
                    <td colSpan={11} className="px-3 py-3.5 text-right text-xs font-black text-slate-600 dark:text-slate-300 uppercase tracking-wider">Grand Total:</td>
                    <td className="px-3 py-3.5 font-black text-xl text-indigo-600 dark:text-indigo-400">₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</td>
                  </tr>
                </tfoot>

              </table>
            </div>
            </div>
          )}
          {(po.termsAndConditions || po.termsBlock) && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">General Terms & Conditions (GTC)</p>
              <p className="text-xs text-slate-650 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/50 p-3 rounded-xl whitespace-pre-wrap font-mono max-h-48 overflow-y-auto">{po.termsAndConditions || po.termsBlock}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Add Supplier Inline ──────────────────────────────────────────────────────
const AddSupplierInline = QuickAddSupplierModal;

// ─── Supplier Select ──────────────────────────────────────────────────────────
function SupplierSelect({ suppliers, value, onChange, onAddNew, disabled }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = React.useRef(null);
  const filtered = suppliers.filter(s =>
    s.name.toLowerCase().includes(search.toLowerCase()) ||
    (s.phone && s.phone.toLowerCase().includes(search.toLowerCase()))
  );
  React.useEffect(() => {
    const handler = (e) => { if (containerRef.current && !containerRef.current.contains(e.target)) { setOpen(false); setSearch(''); } };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  return (
    <div className="flex gap-2 w-full">
      <div ref={containerRef} className="relative flex-1 min-w-0">
        <button type="button" disabled={disabled} onClick={() => setOpen(!open)}
          className={`w-full px-4 h-[42px] border rounded-xl text-left flex items-center justify-between transition-all duration-200 shadow-sm ${disabled ? 'opacity-60 cursor-not-allowed bg-slate-100/50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800' : open ? 'bg-indigo-50/50 border-indigo-400 ring-4 ring-indigo-500/10 dark:bg-indigo-900/10 dark:border-indigo-500' : 'bg-slate-50/50 dark:bg-slate-900/50 border-slate-300 dark:border-slate-700 hover:border-indigo-400 hover:bg-white dark:hover:bg-slate-800'}`}>
          <span className={value ? 'text-slate-900 dark:text-white truncate font-medium text-sm' : 'text-slate-500 dark:text-slate-400 text-sm'}>
            {value ? `${value.name} (${value.phone || 'N/A'})` : 'Select Supplier...'}
          </span>
          <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180 text-indigo-500' : ''}`} />
        </button>
        {open && !disabled && (
          <div className="absolute z-50 mt-2 w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
            <div className="p-2 border-b border-slate-100 dark:border-slate-700 relative bg-slate-50/50 dark:bg-slate-900/50">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
              <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search supplier..." className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 focus:outline-none focus:border-indigo-500 dark:text-white" autoFocus />
            </div>
            <ul className="max-h-60 overflow-y-auto p-1">
              {filtered.length === 0 ? <li className="px-4 py-8 text-sm text-slate-500 text-center">No suppliers found</li> :
                filtered.map(s => (
                  <li key={s.id} onMouseDown={() => { onChange(s); setOpen(false); setSearch(''); }}
                    className="px-4 py-2.5 mx-1 my-0.5 rounded-lg text-sm cursor-pointer hover:bg-indigo-50 hover:text-indigo-700 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300 transition-colors flex items-center justify-between group">
                    <span className="font-medium text-slate-700 group-hover:text-indigo-700 dark:text-slate-300 dark:group-hover:text-indigo-300">{s.name}</span>
                    <span className="text-xs text-slate-400">{s.phone}</span>
                  </li>
                ))}
            </ul>
          </div>
        )}
      </div>
      {!disabled && (
        <Button type="button" onClick={onAddNew} className="bg-indigo-600 hover:bg-indigo-700 text-white shrink-0 px-4 rounded-xl shadow-sm h-[42px]">
          <Plus className="w-5 h-5" />
        </Button>
      )}
    </div>
  );
}

// ─── PR Select (replaces PQ Select) ──────────────────────────────────────────
function PRSelect({ prs = [], existingPOPrNos = [], value, onChange }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const containerRef = React.useRef(null);
  const sorted = [...prs]
    .filter(pr => ['Approved', 'Submitted', 'PO Issued'].includes(pr.status) || pr.status)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const filtered = sorted.filter(p =>
    p.prNo?.toLowerCase().includes(search.toLowerCase()) ||
    p.assetName?.toLowerCase().includes(search.toLowerCase()) ||
    p.requesterName?.toLowerCase().includes(search.toLowerCase())
  );
  React.useEffect(() => {
    const handler = (e) => { if (containerRef.current && !containerRef.current.contains(e.target)) { setOpen(false); setSearch(''); } };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);
  return (
    <div ref={containerRef} className="relative w-full">
      <button type="button" onClick={() => setOpen(!open)}
        className={`w-full px-4 h-10 border rounded-xl text-left flex items-center justify-between transition-all duration-200 shadow-sm ${open ? 'bg-indigo-50/50 border-indigo-400 ring-4 ring-indigo-500/10 dark:bg-indigo-900/10 dark:border-indigo-500' : 'bg-slate-50/50 dark:bg-slate-900/50 border-slate-300 dark:border-slate-700 hover:border-indigo-400 hover:bg-white dark:hover:bg-slate-800'}`}>
        <span className={value ? 'text-slate-900 dark:text-white truncate font-medium text-sm' : 'text-slate-500 dark:text-slate-400 text-sm'}>
          {value ? `${value.prNo} — ${value.assetName}` : 'Select Purchase Request (PR)...'}
        </span>
        <ChevronDown className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${open ? 'rotate-180 text-indigo-500' : ''}`} />
      </button>
      {open && (
        <div className="absolute z-50 mt-2 w-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-xl overflow-hidden animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="p-2 border-b border-slate-100 dark:border-slate-700 relative bg-slate-50/50 dark:bg-slate-900/50">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
            <input type="text" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search PR No, Asset or Requester..." className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-950 focus:outline-none focus:border-indigo-500 dark:text-white" autoFocus />
          </div>
          <ul className="max-h-72 overflow-y-auto p-1">
            {filtered.length === 0 ? <li className="px-4 py-8 text-sm text-slate-500 text-center">No PRs found</li> :
              filtered.map(p => {
                const alreadyHasPO = existingPOPrNos.includes(p.prNo);
                return (
                  <li key={p.id}
                    onMouseDown={() => {
                      if (alreadyHasPO) return;
                      onChange(p); setOpen(false); setSearch('');
                    }}
                    className={`px-4 py-2.5 mx-1 my-0.5 rounded-lg text-sm transition-colors flex flex-col justify-start group ${alreadyHasPO ? 'opacity-50 cursor-not-allowed bg-slate-50 dark:bg-slate-900' : 'cursor-pointer hover:bg-indigo-50 hover:text-indigo-700 dark:hover:bg-indigo-500/10 dark:hover:text-indigo-300'}`}>
                    <div className="flex justify-between w-full">
                      <span className="font-semibold text-slate-700 dark:text-slate-300 group-hover:text-indigo-700 dark:group-hover:text-indigo-300 font-mono text-xs">{p.prNo}</span>
                      <div className="flex items-center gap-2">
                        {alreadyHasPO && <span className="text-[10px] bg-violet-100 text-violet-600 px-2 py-0.5 rounded-full font-bold">PO Raised</span>}
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${p.status === 'Approved' ? 'bg-emerald-100 text-emerald-600' : p.status === 'PO Issued' ? 'bg-violet-100 text-violet-600' : 'bg-blue-100 text-blue-600'}`}>{p.status}</span>
                      </div>
                    </div>
                    <span className="text-xs text-slate-500 mt-0.5 truncate">{p.assetName} • {p.requesterName} • {p.department}</span>
                    <span className="text-[10px] text-slate-400">Est. ₹{Number(p.estimatedTotalCost || 0).toLocaleString('en-IN')} • {p.createdAt ? format(new Date(p.createdAt), 'dd MMM yyyy') : '—'}</span>
                  </li>
                );
              })}
          </ul>
        </div>
      )}
    </div>
  );
}

// ─── Charge Row with GST Checkbox ─────────────────────────────────────────────
function ChargeRow({ label, fieldKey, value, gstState, isInterState, disabled, onChange, onGstChange, onConfigureGst }) {
  const numVal = Number(value || 0);
  const gstChecked = gstState && typeof gstState === 'object' ? !!gstState.applied : !!gstState;
  const gstRate = isInterState ? 18 : (gstState && typeof gstState === 'object' && gstState.rate !== undefined ? Number(gstState.rate) : 18);
  const gstLabel = isInterState ? 'IGST 18%' : `GST ${gstRate}% (CGST+SGST)`;
  const gstAmt = gstChecked && numVal > 0 ? numVal * (gstRate / 100) : 0;
  // GST checkbox is only active when there is a non-zero amount entered
  const gstCheckboxDisabled = disabled || numVal <= 0;
  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-700/60 rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between">
        <Label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{label}</Label>
        <div className="flex items-center gap-1.5">
          <label className={`flex items-center gap-1.5 select-none ${gstCheckboxDisabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}>
            <input
              type="checkbox"
              checked={gstChecked && numVal > 0}
              disabled={gstCheckboxDisabled}
              onChange={e => onGstChange(e.target.checked)}
              className="w-3.5 h-3.5 rounded accent-indigo-600 disabled:opacity-50 disabled:cursor-not-allowed"
            />
            <span className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400">{gstLabel}</span>
          </label>
          {gstChecked && !isInterState && !disabled && (
            <button
              type="button"
              onClick={onConfigureGst}
              className="p-1 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md text-slate-400 hover:text-indigo-600 transition-colors"
              title="Configure GST Rate"
            >
              <Edit className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
      <Input
        type="number"
        min="0"
        step="0.01"
        value={value}
        disabled={disabled}
        onChange={e => {
          onChange(e.target.value);
          // Auto-uncheck GST if the value is cleared to 0
          if ((!e.target.value || Number(e.target.value) <= 0) && gstChecked) {
            onGstChange(false);
          }
        }}
        placeholder="0.00"
        className="h-8 rounded-lg text-sm disabled:opacity-60"
      />
      {gstChecked && numVal > 0 && (
        <p className="text-[10px] text-indigo-500 font-medium">
          + GST: ₹{gstAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
        </p>
      )}
    </div>
  );
}

// ─── Create PO Form ───────────────────────────────────────────────────────────
function CreatePOForm({ onBack, isReadOnly, prefillFromPQ, editPOId }) {
  const user = useAuthStore(s => s.user);
  const [rawSavedDraft] = useState(() => readAssetDraft('orders', user?.id, editPOId, PO_DATE_FIELDS));
  const hasMatchingPrefillDraft = Boolean(
    !editPOId &&
    rawSavedDraft &&
    (!prefillFromPQ || rawSavedDraft.extras?.sourcePqId === prefillFromPQ.id)
  );
  const savedDraft = editPOId ? rawSavedDraft : (hasMatchingPrefillDraft ? rawSavedDraft : null);

  const [poMode, setPoMode] = useState(() => savedDraft?.extras?.poMode || 'pr'); // 'pr' or 'direct'
  const [sourcePqId, setSourcePqId] = useState(() => savedDraft?.extras?.sourcePqId || prefillFromPQ?.id || null);
  const [form, setForm] = useState(() => savedDraft?.form || {
    prId: '',
    prNo: '',
    pqId: '',
    pqNo: '',
    department: 'IT',
    costCenter: 'CC-IT-001',
    vendorName: '',
    vendorGstin: '',
    vendorPan: '',
    vendorAddress: '',
    currency: 'INR',
    poDate: null,
    deliveryDate: null,
    deliveryAddress: 'Factory / Registered Office Address',
    paymentTerms: 'Net 30',
    paymentMode: 'Bank Transfer (NEFT)',
    freight: '',
    loadingCharges: '',
    unloadingCharges: '0',
    packingCharges: '',
    insurance: '',
    otherCharges: '',
    tds: '',
    supplierQuoteRef: '',
    isInterState: false,
    applyGst: true,
    termsAndConditions: '',
    items: [],
  });

  const [chargeGstStates, setChargeGstStates] = useState(() => savedDraft?.extras?.chargeGstStates || {
    freight: { applied: false, rate: 18 },
    loadingCharges: { applied: false, rate: 18 },
    unloadingCharges: { applied: false, rate: 18 },
    packingCharges: { applied: false, rate: 18 },
    insurance: { applied: false, rate: 18 },
    otherCharges: { applied: false, rate: 18 },
  });

  const [originalIsInterState, setOriginalIsInterState] = useState(() => savedDraft?.extras?.originalIsInterState ?? null);
  const [activeChargeGstEdit, setActiveChargeGstEdit] = useState(null);
  const [error, setError] = useState('');
  const [showAddSupplier, setShowAddSupplier] = useState(false);
  const qc = useQueryClient();

  const draft = useAssetFormDraft({
    moduleKey: 'orders',
    userId: user?.id,
    editId: editPOId,
    savedDraft,
    form,
    extras: { poMode, chargeGstStates, originalIsInterState, sourcePqId },
  });
  const hydratedVendorGstinRef = React.useRef(savedDraft ? (savedDraft.form?.vendorGstin || '') : undefined);
  const appliedPrefillPqIdRef = React.useRef(hasMatchingPrefillDraft && prefillFromPQ ? prefillFromPQ.id : null);

  const isFinanceLocked = Boolean(isReadOnly);

  const { data: taxSettings } = useQuery({
    queryKey: ['tax-settings'],
    queryFn: () => api.get('/setup/tax').then(r => r.data),
  });

  const { data: prs = [] } = useQuery({
    queryKey: ['asset-prs'],
    queryFn: () => api.get('/asset-management/requests').then(r => r.data),
  });

  const { data: pqs = [] } = useQuery({
    queryKey: ['asset-pqs'],
    queryFn: () => api.get('/asset-management/quotations').then(r => r.data),
  });

  const { data: editPO, isLoading: isLoadingPO } = useQuery({
    queryKey: ['asset-po', editPOId],
    queryFn: () => api.get(`/asset-management/orders/${editPOId}`).then(r => r.data),
    enabled: !!editPOId,
  });

  const handleIsInterStateChange = (newVal) => {
    if (isFinanceLocked) return;
    update('isInterState', newVal);
    if (originalIsInterState !== null && originalIsInterState !== newVal) {
      Swal.fire({
        icon: 'warning',
        title: 'GST Supply Type Changed',
        text: `You have changed the supply type to ${newVal ? 'Inter-state (IGST)' : 'Intra-state (CGST+SGST)'}, which deviates from the linked Purchase Quotation (${originalIsInterState ? 'Inter-state/IGST' : 'Intra-state/CGST+SGST'}).`,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 4500,
        timerProgressBar: true,
        customClass: {
          popup: 'rounded-2xl border border-amber-200 bg-amber-50 dark:bg-amber-950/90 text-slate-800 dark:text-slate-100',
          title: 'text-sm font-bold text-amber-800 dark:text-amber-300',
          htmlContainer: 'text-xs text-amber-700 dark:text-amber-400'
        }
      });
    }
  };

  useEffect(() => {
    if (editPO) {
      if (draft.hasSavedOrEditedDraft()) return;
      draft.beginServerHydration();
      hydratedVendorGstinRef.current = editPO.vendorGstin || '';
      if (editPO.prNo === 'Direct' || !editPO.prNo) {
        setPoMode('direct');
      } else {
        setPoMode('pr');
      }
      const legacyExtras = allocateLegacyHeaderDiscount(editPO.items || [], editPO.discount);
      setForm({
        prId: prs.find(p => p.prNo === editPO.prNo)?.id || '',
        prNo: editPO.prNo || '',
        pqId: editPO.pqId || '',
        pqNo: editPO.pqNo || '',
        department: editPO.costCenter ? editPO.costCenter.replace('CC-', '').split('-')[0] : 'IT',
        costCenter: editPO.costCenter || 'CC-IT-001',
        vendorName: editPO.vendorName || '',
        vendorGstin: editPO.vendorGstin || '',
        vendorPan: editPO.vendorPan || '',
        vendorAddress: editPO.address || '',
        currency: editPO.currency || 'INR',
        poDate: editPO.poDate ? new Date(editPO.poDate) : null,
        deliveryDate: editPO.deliveryDate ? new Date(editPO.deliveryDate) : null,
        deliveryAddress: editPO.shipTo || 'Factory / Registered Office Address',
        paymentTerms: editPO.paymentTerms || 'Net 30',
        paymentMode: editPO.paymentMode || 'Bank Transfer (NEFT)',
        freight: editPO.freight !== undefined ? String(editPO.freight) : '',
        loadingCharges: editPO.loadingCharges !== undefined ? String(editPO.loadingCharges) : '',
        unloadingCharges: '0',
        packingCharges: editPO.packingCharges !== undefined ? String(editPO.packingCharges) : '',
        insurance: editPO.insurance !== undefined ? String(editPO.insurance) : '',
        otherCharges: editPO.otherCharges !== undefined ? String(editPO.otherCharges) : '',
        tds: editPO.tds !== undefined ? String(editPO.tds) : '',
        supplierQuoteRef: editPO.supplierQuoteRef || '',
        isInterState: editPO.isInterState,
        applyGst: editPO.applyGst !== undefined ? Boolean(editPO.applyGst) : true,
        termsAndConditions: editPO.termsBlock || editPO.termsAndConditions || '',
        items: editPO.items?.map((i, idx) => ({
          itemCode: i.itemCode,
          category: i.category || 'IT Equipment',
          itemDescription: i.itemDescription || i.description || '',
          hsnSac: i.hsnSac || i.hsnCode || '8471',
          quantity: Number(i.quantity !== undefined ? i.quantity : (i.orderedQty !== undefined ? i.orderedQty : 1)) || 1,
          unit: i.unit || i.uom || 'Nos',
          unitPrice: String(i.unitPrice !== undefined ? i.unitPrice : ''),
          ...hydrateLineItemDiscount(i, legacyExtras[idx]),
          gstRate: Number(i.gstRate !== undefined ? i.gstRate : 18),
          remarks: i.remarks || '',
        })) || [],
      });

      if (pqs.length > 0) {
        const linkedPQ = editPO.pqNo
          ? pqs.find(q => q.pqNo === editPO.pqNo)
          : pqs.find(q => q.prNo === editPO.prNo && q.vendorName === editPO.vendorName);
        if (linkedPQ) {
          const companyStateCode = taxSettings?.companyGstin ? taxSettings.companyGstin.trim().substring(0, 2) : '33';
          const isInter = linkedPQ.stateCode ? linkedPQ.stateCode !== companyStateCode : (linkedPQ.vendorGstin ? linkedPQ.vendorGstin.trim().substring(0, 2) !== companyStateCode : false);
          setOriginalIsInterState(isInter);
        }
      }

      if (editPO.chargeGstStates) {
        try {
          const parsed = typeof editPO.chargeGstStates === 'string'
            ? JSON.parse(editPO.chargeGstStates)
            : editPO.chargeGstStates;
          
          const parseLegacy = (val) => {
            if (!val) return { applied: false, rate: 18 };
            if (val === true || val === 'true') return { applied: true, rate: 18 };
            if (typeof val === 'object') return { applied: !!val.applied, rate: val.rate !== undefined ? Number(val.rate) : 18 };
            return { applied: false, rate: 18 };
          };

          setChargeGstStates({
            freight: parseLegacy(parsed.freight || parsed.shippingCharges),
            loadingCharges: parseLegacy(parsed.loadingCharges),
            unloadingCharges: { applied: false, rate: 18 },
            packingCharges: parseLegacy(parsed.packingCharges),
            insurance: parseLegacy(parsed.insurance),
            otherCharges: parseLegacy(parsed.otherCharges),
          });
        } catch (e) {
          console.error(e);
        }
      }
    }
  }, [editPO, prs, pqs]);

  const { data: pos = [] } = useQuery({
    queryKey: ['asset-pos'],
    queryFn: () => api.get('/asset-management/purchase-orders').then(r => r.data),
  });

  useEffect(() => {
    if (prefillFromPQ && prs.length > 0) {
      if (appliedPrefillPqIdRef.current === prefillFromPQ.id) return;
      appliedPrefillPqIdRef.current = prefillFromPQ.id;
      const pq = prefillFromPQ;
      hydratedVendorGstinRef.current = pq.vendorGstin || '';
      setSourcePqId(pq.id);
      draft.markDirty();
      const linkedPR = prs.find(p => p.prNo === pq.prNo);
      
      const companyStateCode = taxSettings?.companyGstin ? taxSettings.companyGstin.trim().substring(0, 2) : '33';
      const isInterState = pq.stateCode ? pq.stateCode !== companyStateCode : (pq.vendorGstin ? pq.vendorGstin.trim().substring(0, 2) !== companyStateCode : false);
      setOriginalIsInterState(isInterState);
      
      const legacyExtras = allocateLegacyHeaderDiscount(pq.items || [], pq.discount);
      const items = (pq.items || []).map((i, idx) => ({
        category: i.category || 'IT Equipment',
        itemDescription: i.itemDescription || i.description || '',
        hsnSac: i.hsnSac || i.hsnCode || CATEGORY_MAP[i.category]?.hsn || '8471',
        quantity: Number(i.quantity) || 1,
        unit: i.unit || i.uom || 'Nos',
        unitPrice: Number(i.unitPrice || 0),
        ...hydrateLineItemDiscount(i, legacyExtras[idx]),
        gstRate: Number(i.gstRate || 18),
        remarks: i.remarks || '',
      }));

      setForm(prev => ({
        ...prev,
        prId: linkedPR ? linkedPR.id : '',
        prNo: pq.prNo,
        pqId: pq.id,
        pqNo: pq.pqNo,
        vendorName: pq.vendorName || '',
        vendorGstin: pq.vendorGstin || '',
        vendorPan: pq.vendorPan || '',
        vendorAddress: pq.address || '',
        currency: pq.currency || 'INR',
        paymentTerms: pq.paymentTerms || 'Net 30',
        paymentMode: pq.paymentMode || 'Bank Transfer (NEFT)',
        freight: pq.shippingCharges !== undefined ? String(pq.shippingCharges) : '',
        loadingCharges: pq.loadingCharges !== undefined ? String(pq.loadingCharges) : '',
        unloadingCharges: '0',
        packingCharges: pq.packingCharges !== undefined ? String(pq.packingCharges) : '',
        insurance: pq.insurance !== undefined ? String(pq.insurance) : '',
        otherCharges: pq.otherCharges !== undefined ? String(pq.otherCharges) : '',
        tds: pq.tds !== undefined ? String(pq.tds) : '',
        supplierQuoteRef: pq.supplierQuoteRef || '',
        termsAndConditions: pq.termsAndConditions || '',
        isInterState,
        items,
      }));

      if (pq.chargeGstStates) {
        try {
          const parsed = typeof pq.chargeGstStates === 'string'
            ? JSON.parse(pq.chargeGstStates)
            : pq.chargeGstStates;
          
          const parseLegacy = (val) => {
            if (!val) return { applied: false, rate: 18 };
            if (val === true || val === 'true') return { applied: true, rate: 18 };
            if (typeof val === 'object') return { applied: !!val.applied, rate: val.rate !== undefined ? Number(val.rate) : 18 };
            return { applied: false, rate: 18 };
          };

          setChargeGstStates({
            freight: parseLegacy(parsed.shippingCharges || parsed.freight),
            loadingCharges: parseLegacy(parsed.loadingCharges),
            unloadingCharges: { applied: false, rate: 18 },
            packingCharges: parseLegacy(parsed.packingCharges),
            insurance: parseLegacy(parsed.insurance),
            otherCharges: parseLegacy(parsed.otherCharges),
          });
        } catch (e) {
          console.error(e);
        }
      }
    }
  }, [prefillFromPQ, prs]);

  const existingPOPrNos = pos.map(p => p.prNo).filter(Boolean);

  const { data: suppliers = [], refetch: refetchSuppliers } = useQuery({
    queryKey: ['suppliers'],
    queryFn: () => api.get('/parties/suppliers').then(r => r.data?.data || r.data || []),
  });

  const calcTotals = (item) => calcLineItemAmounts(item, {
    applyGst: form.applyGst,
    isInterState: form.isInterState,
  });

  const totals = form.items.reduce((acc, item) => {
    const c = calcTotals(item);
    return {
      gross: acc.gross + c.grossAmount,
      discount: acc.discount + c.discountAmount,
      taxable: acc.taxable + c.taxableBase,
      gst: acc.gst + c.gstAmount,
      total: acc.total + c.totalWithGst,
    };
  }, { gross: 0, discount: 0, taxable: 0, gst: 0, total: 0 });

  const freight = Number(form.freight || 0);
  const loadingCharges = Number(form.loadingCharges || 0);
  const unloadingCharges = Number(form.unloadingCharges || 0);
  const packingCharges = Number(form.packingCharges || 0);
  const insurance = Number(form.insurance || 0);
  const otherCharges = Number(form.otherCharges || 0);
  const tds = Number(form.tds || 0);

  const calcChargeGst = (val, key) => {
    const state = chargeGstStates[key];
    if (!state) return 0;
    const isApplied = (state === true) || (state === 'true') || (state && (state.applied === true || state.applied === 'true'));
    if (isApplied && Number(val) > 0) {
      const rate = form.isInterState ? 18 : (state.rate !== undefined ? Number(state.rate) : 18);
      return Number(val) * (rate / 100);
    }
    return 0;
  };

  const extraGst = form.applyGst ? (
    calcChargeGst(freight, 'freight') +
    calcChargeGst(loadingCharges, 'loadingCharges') +
    calcChargeGst(packingCharges, 'packingCharges') +
    calcChargeGst(insurance, 'insurance') +
    calcChargeGst(otherCharges, 'otherCharges')
  ) : 0;

  // Discount is deducted per line item prior to GST (stored inside totals.discount, already subtracted from totals.taxable)
  const preRoundTotal = totals.taxable + totals.gst + extraGst + freight + loadingCharges + unloadingCharges + packingCharges + insurance + otherCharges - tds;
  const grandTotal = Math.round(preRoundTotal);
  const roundOff = grandTotal - preRoundTotal;

  const mutation = useMutation({
    mutationFn: data => {
      if (editPOId) {
        return api.put(`/asset-management/orders/${editPOId}`, data).then(r => r.data);
      }
      return api.post('/asset-management/orders', data).then(r => r.data);
    },
    onSuccess: () => {
      draft.clearDraftOnSubmit();
      qc.invalidateQueries({ queryKey: ['asset-pos'] });
      qc.invalidateQueries({ queryKey: ['asset-prs'] });
      if (editPOId) {
        qc.invalidateQueries({ queryKey: ['asset-po', editPOId] });
      }
      Swal.fire({
        icon: 'success',
        title: editPOId ? 'Purchase Order Updated!' : 'Purchase Order Created!',
        text: editPOId ? 'PO has been updated successfully.' : 'PO has been issued successfully.',
        confirmButtonColor: '#4f46e5'
      }).then(() => onBack());
    },
    onError: err => setError(err.response?.data?.error || `Failed to save PO`),
  });

  const handleSubmit = e => {
    e.preventDefault();
    setError('');
    if (poMode === 'pr' && !form.prId) {
      setError('Please select a Purchase Request (PR) to link this PO, or switch to "Direct PO (No PR)" mode above.');
      return;
    }
    if (!form.poDate) { setError('PO Date is required'); return; }
    if (!form.vendorName) { setError('Vendor name is required'); return; }
    if (form.items.length === 0) { setError('No items found. Add at least one line item.'); return; }
    if (form.items.some(i => !i.itemDescription || !i.unitPrice)) { setError('All item fields are required'); return; }
    if (!editPOId && form.prNo && form.prNo !== 'Direct' && existingPOPrNos.includes(form.prNo)) {
      setError(`A Purchase Order has already been raised for PR ${form.prNo}. Each PR allows only one PO.`);
      return;
    }
    mutation.mutate({
      ...form,
      prId: poMode === 'direct' ? '' : form.prId,
      prNo: poMode === 'direct' ? 'Direct' : (form.prNo || 'Direct'),
      pqId: poMode === 'direct' ? '' : form.pqId,
      pqNo: poMode === 'direct' ? '' : form.pqNo,
      isDirect: poMode === 'direct',
      discount: totals.discount,
      freight: Number(form.freight || 0),
      loadingCharges: Number(form.loadingCharges || 0),
      unloadingCharges: 0,
      packingCharges: Number(form.packingCharges || 0),
      insurance: Number(form.insurance || 0),
      otherCharges: Number(form.otherCharges || 0),
      tds: Number(form.tds || 0),
      supplierQuoteRef: form.supplierQuoteRef || '',
      isInterState: Boolean(form.isInterState),
      applyGst: Boolean(form.applyGst),
      chargeGstStates,
      items: form.items.map(i => {
        const c = calcTotals(i);
        return {
          ...i,
          discountType: i.discountType || 'amount',
          discountValue: i.discountValue ?? '',
          discountAmount: c.discountAmount,
          discountPercent: c.discountPercent,
          totalBeforeTax: c.totalBeforeTax,
          gstAmount: c.gstAmount,
          totalWithGst: c.totalWithGst,
        };
      })
    });
  };

  const update = (f, v) => setForm(p => ({ ...p, [f]: v }));
  const updateItem = (idx, f, v) => setForm(p => ({ ...p, items: p.items.map((item, i) => i === idx ? { ...item, [f]: v } : item) }));
  const addItem = () => setForm(p => ({ ...p, items: [...p.items, { category: 'IT Equipment', itemDescription: '', hsnSac: '8471', quantity: 1, unit: 'Nos', unitPrice: '', discountType: 'amount', discountValue: '', gstRate: 18, remarks: '' }] }));
  const removeItem = idx => setForm(p => ({ ...p, items: p.items.filter((_, i) => i !== idx) }));

  useEffect(() => {
    if (!taxSettings?.companyGstin) return;
    if (hydratedVendorGstinRef.current !== undefined && hydratedVendorGstinRef.current === (form.vendorGstin || '')) {
      hydratedVendorGstinRef.current = undefined;
      return;
    }
    hydratedVendorGstinRef.current = undefined;
    const vendorGstin = form.vendorGstin || '';
    const companyGstin = taxSettings.companyGstin;
    const vState = vendorGstin.trim().substring(0, 2);
    const cState = companyGstin.trim().substring(0, 2);
    if (vState.length === 2 && cState.length === 2) {
      setForm(prev => ({ ...prev, isInterState: vState !== cState }));
    }
  }, [form.vendorGstin, taxSettings?.companyGstin]);

  const handleCategoryChange = (idx, category) => {
    const mapDetails = CATEGORY_MAP[category] || { hsn: '8471', gst: 18 };
    setForm(p => ({
      ...p,
      items: p.items.map((item, i) => i === idx ? { ...item, category, hsnSac: mapDetails.hsn, gstRate: mapDetails.gst } : item)
    }));
  };

  const fillFromPR = (pr) => {
    if (!pr) {
      setForm(prev => ({
        ...prev,
        prId: '',
        prNo: '',
        pqId: '',
        pqNo: '',
        vendorName: '',
        vendorGstin: '',
        vendorPan: '',
        vendorAddress: '',
        currency: 'INR',
        paymentTerms: 'Net 30',
        paymentMode: 'Bank Transfer (NEFT)',
        freight: '',
        loadingCharges: '',
        unloadingCharges: '0',
        packingCharges: '',
        insurance: '',
        otherCharges: '',
        tds: '',
        supplierQuoteRef: '',
        termsAndConditions: '',
        isInterState: false,
        items: [],
      }));
      setChargeGstStates({
        freight: false,
        loadingCharges: false,
        unloadingCharges: false,
        packingCharges: false,
        insurance: false,
        otherCharges: false,
      });
      setOriginalIsInterState(null);
      return;
    }

    const pq = pqs.find(q => q.prNo === pr.prNo && q.status !== 'Cancelled');
    
    if (pq) {
      const companyStateCode = taxSettings?.companyGstin ? taxSettings.companyGstin.trim().substring(0, 2) : '33';
      const isInterState = pq.stateCode ? pq.stateCode !== companyStateCode : (pq.vendorGstin ? pq.vendorGstin.trim().substring(0, 2) !== companyStateCode : false);
      setOriginalIsInterState(isInterState);
      
      const legacyExtras = allocateLegacyHeaderDiscount(pq.items || [], pq.discount);
      const items = (pq.items || []).map((i, idx) => ({
        category: i.category || 'IT Equipment',
        itemDescription: i.itemDescription || i.description || '',
        hsnSac: i.hsnSac || i.hsnCode || CATEGORY_MAP[i.category]?.hsn || '8471',
        quantity: Number(i.quantity) || 1,
        unit: i.unit || i.uom || 'Nos',
        unitPrice: Number(i.unitPrice || 0),
        ...hydrateLineItemDiscount(i, legacyExtras[idx]),
        gstRate: Number(i.gstRate || 18),
        remarks: i.remarks || '',
      }));

      setForm(prev => ({
        ...prev,
        prId: pr.id,
        prNo: pr.prNo,
        pqId: pq.id,
        pqNo: pq.pqNo,
        vendorName: pq.vendorName || '',
        vendorGstin: pq.vendorGstin || '',
        vendorPan: pq.vendorPan || '',
        vendorAddress: pq.address || '',
        currency: pq.currency || 'INR',
        paymentTerms: pq.paymentTerms || 'Net 30',
        paymentMode: pq.paymentMode || 'Bank Transfer (NEFT)',
        freight: pq.shippingCharges !== undefined ? String(pq.shippingCharges) : '',
        loadingCharges: pq.loadingCharges !== undefined ? String(pq.loadingCharges) : '',
        unloadingCharges: '0',
        packingCharges: pq.packingCharges !== undefined ? String(pq.packingCharges) : '',
        insurance: pq.insurance !== undefined ? String(pq.insurance) : '',
        otherCharges: pq.otherCharges !== undefined ? String(pq.otherCharges) : '',
        tds: pq.tds !== undefined ? String(pq.tds) : '',
        supplierQuoteRef: pq.supplierQuoteRef || '',
        termsAndConditions: pq.termsAndConditions || '',
        isInterState,
        items,
      }));

      if (pq.chargeGstStates) {
        try {
          const parsed = typeof pq.chargeGstStates === 'string'
            ? JSON.parse(pq.chargeGstStates)
            : pq.chargeGstStates;
          
          const parseLegacy = (val) => {
            if (!val) return { applied: false, rate: 18 };
            if (val === true || val === 'true') return { applied: true, rate: 18 };
            if (typeof val === 'object') return { applied: !!val.applied, rate: val.rate !== undefined ? Number(val.rate) : 18 };
            return { applied: false, rate: 18 };
          };

          setChargeGstStates({
            freight: parseLegacy(parsed.shippingCharges || parsed.freight),
            loadingCharges: parseLegacy(parsed.loadingCharges),
            unloadingCharges: { applied: false, rate: 18 },
            packingCharges: parseLegacy(parsed.packingCharges),
            insurance: parseLegacy(parsed.insurance),
            otherCharges: parseLegacy(parsed.otherCharges),
          });
        } catch (e) {
          console.error(e);
        }
      }
    } else {
      // Direct PR -> PO flow without a PQ
      let items = [];
      if (Array.isArray(pr.items) && pr.items.length > 0) {
        items = pr.items.map(i => ({
          category: i.category || pr.category || 'IT Equipment',
          itemDescription: i.description || i.itemDescription || pr.assetName || '',
          hsnSac: i.hsnCode || i.hsnSac || CATEGORY_MAP[i.category || pr.category]?.hsn || '8471',
          quantity: Number(i.quantity) || 1,
          unit: i.uom || i.unit || 'Nos',
          unitPrice: Number(i.unitPrice || i.estimatedUnitCost || 0) || '',
          discountType: 'amount',
          discountValue: '',
          gstRate: Number(i.gstRate || 18),
          remarks: i.remarks || '',
        }));
      } else {
        const catMap = CATEGORY_MAP[pr.category] || { hsn: '8471', gst: 18 };
        items = [{
          category: pr.category || 'IT Equipment',
          itemDescription: pr.assetName || '',
          hsnSac: pr.hsnCode || catMap.hsn,
          quantity: Number(pr.quantity) || 1,
          unit: 'Nos',
          unitPrice: Number(pr.estimatedUnitCost) || '',
          discountType: 'amount',
          discountValue: '',
          gstRate: catMap.gst || 18,
          remarks: pr.remarks || '',
        }];
      }

      setOriginalIsInterState(null);
      setForm(prev => ({
        ...prev,
        prId: pr.id,
        prNo: pr.prNo,
        pqId: '',
        pqNo: '',
        department: pr.department || prev.department,
        costCenter: pr.costCenter || prev.costCenter,
        vendorName: pr.preferredVendor || prev.vendorName || '',
        items,
      }));

      Swal.fire({
        icon: 'info',
        title: 'PR Linked Directly',
        text: `Loaded details from PR ${pr.prNo} (no quotation linked). You can select your supplier and confirm unit prices directly.`,
        timer: 3500,
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
      });
    }
  };

  const chargeFields = [
    { label: 'Freight Charges (₹)', key: 'freight' },
    { label: 'Loading & Unloading Charges (₹)', key: 'loadingCharges' },
    { label: 'Packing Charges (₹)', key: 'packingCharges' },
    { label: 'Insurance (₹)', key: 'insurance' },
    { label: 'Other Charges (₹)', key: 'otherCharges' },
  ];

  if (editPOId && isLoadingPO) {
    return (
      <div className="flex flex-col items-center justify-center py-20 gap-4">
        <Loader2 className="w-10 h-10 animate-spin text-indigo-600" />
        <p className="text-sm text-slate-500">Loading purchase order details...</p>
      </div>
    );
  }

  // Group item taxes by GST rate for tooltip & dynamic display
  const taxRows = [];
  const taxBreakdown = {};
  
  if (form.applyGst) {
    form.items.forEach(item => {
      const rate = Number(item.gstRate || 0);
      const { taxableBase: base } = calcTotals(item);
      if (base <= 0) return;
      const gst = base * (rate / 100);
      if (!taxBreakdown[rate]) {
        taxBreakdown[rate] = { rate, taxable: 0, gst: 0, items: [], charges: [] };
      }
      taxBreakdown[rate].taxable += base;
      taxBreakdown[rate].gst += gst;
      taxBreakdown[rate].items.push({
        description: item.itemDescription || 'Asset Item',
        taxable: base,
        gstRate: rate,
        gstAmount: gst,
        total: base + gst
      });
    });

    const addChargeTax = (val, key, label) => {
      const numVal = Number(val || 0);
      if (numVal <= 0) return;
      const state = chargeGstStates[key];
      const gstChecked = state === true || state === 'true' || (state && state.applied === true);
      if (gstChecked) {
        const rate = form.isInterState ? 18 : Number(state.rate || 18);
        const gst = numVal * (rate / 100);
        if (!taxBreakdown[rate]) {
          taxBreakdown[rate] = { rate, taxable: 0, gst: 0, items: [], charges: [] };
        }
        taxBreakdown[rate].taxable += numVal;
        taxBreakdown[rate].gst += gst;
        taxBreakdown[rate].charges.push({
          label,
          taxable: numVal,
          gstRate: rate,
          gstAmount: gst,
          total: numVal + gst
        });
      }
    };
    
    addChargeTax(freight, 'freight', 'Freight');
    addChargeTax(loadingCharges, 'loadingCharges', 'Loading & Unloading');
    addChargeTax(packingCharges, 'packingCharges', 'Packing Charges');
    addChargeTax(insurance, 'insurance', 'Insurance');
    addChargeTax(otherCharges, 'otherCharges', 'Other Charges');

    // Generate CGST / SGST or IGST rows sorted by rate
    Object.values(taxBreakdown).sort((a, b) => a.rate - b.rate).forEach(tb => {
      if (form.isInterState) {
        taxRows.push({
          label: `IGST @ ${tb.rate}%`,
          value: tb.gst,
          breakdown: tb
        });
      } else {
        const halfRate = Number((tb.rate / 2).toFixed(2));
        taxRows.push({
          label: `CGST @ ${halfRate}%`,
          value: tb.gst / 2,
          breakdown: tb
        });
        taxRows.push({
          label: `SGST @ ${halfRate}%`,
          value: tb.gst / 2,
          breakdown: tb
        });
      }
    });
  } else {
    taxRows.push({
      label: 'GST (Exempted)',
      value: 0,
      breakdown: null
    });
  }

  const summaryItems = [
    ...(totals.discount > 0 ? [
      { label: 'Gross Items Subtotal', value: totals.gross },
      { label: 'Line Discount (Pre-GST)', value: -totals.discount },
    ] : []),
    { label: 'Taxable Value', value: totals.taxable },
    ...taxRows,
    { label: 'Freight', value: freight },
    { label: 'Loading & Unloading', value: loadingCharges },
    { label: 'Packing Charges', value: packingCharges },
    { label: 'Insurance', value: insurance },
    { label: 'Other Charges', value: otherCharges },
    { label: 'TDS Deduction', value: -tds },
    { label: 'Round Off', value: roundOff },
  ];

  return (
    <div className="space-y-6 w-full">
      {activeChargeGstEdit && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 w-full max-w-xs border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
            <h4 className="font-bold text-sm text-slate-900 dark:text-white">
              Configure GST Rate for {activeChargeGstEdit === 'freight' ? 'Freight' : activeChargeGstEdit === 'loadingCharges' ? 'Loading & Unloading' : activeChargeGstEdit === 'packingCharges' ? 'Packing' : activeChargeGstEdit === 'insurance' ? 'Insurance' : 'Other Charges'}
            </h4>
            <div className="space-y-1.5">
              <Label className="text-xs">GST Rate (%)</Label>
              <select
                value={chargeGstStates[activeChargeGstEdit]?.rate || 18}
                onChange={e => {
                  const val = Number(e.target.value);
                  setChargeGstStates(prev => ({
                    ...prev,
                    [activeChargeGstEdit]: { ...prev[activeChargeGstEdit], rate: val }
                  }));
                }}
                className="w-full h-10 px-3 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              >
                {[0, 5, 12, 18, 28].map(r => <option key={r} value={r}>{r}%</option>)}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" onClick={() => setActiveChargeGstEdit(null)} className="bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl px-5 h-9">Done</Button>
            </div>
          </div>
        </div>
      )}

      {showAddSupplier && (
        <AddSupplierInline
          onClose={() => setShowAddSupplier(false)}
          onAdded={(newSup) => {
            setShowAddSupplier(false);
            refetchSuppliers().then(() => {
              update('vendorName', newSup.name);
              update('vendorAddress', newSup.address || '');
              update('vendorGstin', newSup.gstin || '');
              update('vendorPan', newSup.pan || '');
            });
          }}
        />
      )}

      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" onClick={onBack} className="rounded-full border border-slate-200 dark:border-slate-700">
          <ArrowLeft className="w-5 h-5" />
        </Button>
        <div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">
            {editPOId ? 'Edit Purchase Order' : 'Issue Purchase Order'}
          </h2>
          <p className="text-sm text-slate-500">
            {editPOId ? 'Modify PO details' : 'SAP B1 Asset Procurement — Step 3 of 8 | Direct PR → PO'}
          </p>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-3 p-4 bg-rose-50 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/50 rounded-2xl text-rose-700 dark:text-rose-400 text-sm">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        {/* PO Source / Workflow Mode */}
        <div className="border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-indigo-950/20 rounded-2xl p-3.5 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-xs font-bold text-indigo-600 dark:text-indigo-400 uppercase tracking-wider flex items-center gap-2">
                <ClipboardList className="w-4 h-4" /> PO Source & Workflow Mode
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Choose whether this PO links to an approved Purchase Request (PR) or is raised directly.
              </p>
            </div>
            
            <div className="inline-flex flex-wrap p-1 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs self-start sm:self-auto">
              <button
                type="button"
                disabled={isFinanceLocked}
                onClick={() => {
                  setPoMode('pr');
                  if (form.prNo === 'Direct') {
                    update('prNo', '');
                    update('prId', '');
                  }
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  poMode === 'pr'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-50'
                }`}
              >
                🔗 Link to PR
              </button>
              <button
                type="button"
                disabled={isFinanceLocked}
                onClick={() => {
                  setPoMode('direct');
                  setForm(p => ({
                    ...p,
                    prId: '',
                    prNo: 'Direct',
                    pqId: '',
                    pqNo: '',
                  }));
                  setOriginalIsInterState(null);
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  poMode === 'direct'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-50'
                }`}
              >
                ⚡ Direct PO (No PR)
              </button>
            </div>
          </div>

          {poMode === 'pr' ? (
            <div className="space-y-3 pt-1">
              <PRSelect
                prs={prs}
                existingPOPrNos={existingPOPrNos}
                value={prs.find(p => p.id === form.prId) || null}
                onChange={pr => fillFromPR(pr)}
              />
              {form.prId && (
                <div className="flex items-center gap-2 p-2.5 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-xl text-xs text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  PR <strong>{form.prNo}</strong> linked — Items loaded.
                </div>
              )}
              <div className="flex items-start gap-2 p-2 bg-amber-50 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-900/40 rounded-xl text-[10px] text-amber-700 dark:text-amber-400">
                <Info className="w-3 h-3 mt-0.5 shrink-0" />
                Select an approved PR to automatically pull item specifications and procurement details into this order.
              </div>
            </div>
          ) : (
            <div className="space-y-3 pt-1">
              <div className="p-3 bg-white dark:bg-slate-900 border border-indigo-100 dark:border-indigo-950 rounded-xl flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-950/50 flex items-center justify-center text-indigo-600 dark:text-indigo-400 font-bold">
                    ⚡
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">Direct Purchase Order Mode Active</h4>
                    <p className="text-[11px] text-slate-500">No Purchase Request (PR) is required. You can select your supplier, allocate to a department budget, and enter order line items directly below.</p>
                  </div>
                </div>
                <div className="shrink-0 hidden sm:block">
                  <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                    Direct PO
                  </span>
                </div>
              </div>

              {/* Department selection for Direct PO */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Department Budget Allocation <span className="text-rose-500">*</span></Label>
                  <div className="relative">
                    <select
                      value={form.department || 'IT'}
                      onChange={e => {
                        const dept = e.target.value;
                        update('department', dept);
                        update('costCenter', `CC-${dept}-001`);
                      }}
                      className="w-full h-10 px-3 pr-8 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                    >
                      {DEPARTMENTS.map(d => <option key={d} value={d}>{d}</option>)}
                    </select>
                    <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-3 pointer-events-none" />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <Label className="text-xs font-medium">Cost Center</Label>
                  <Input
                    value={form.costCenter || `CC-${form.department || 'IT'}-001`}
                    readOnly
                    className="h-10 rounded-xl bg-slate-100/50 dark:bg-slate-800/50 cursor-not-allowed font-mono text-xs text-slate-600 dark:text-slate-400"
                  />
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-2">
            <Building2 className="w-4 h-4 text-indigo-500" /> Vendor & PO Details
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label>Vendor Name <span className="text-rose-500">*</span></Label>
              <SupplierSelect
                suppliers={suppliers}
                disabled={isFinanceLocked}
                value={suppliers.find(s => s.name === form.vendorName) || null}
                onChange={s => {
                  update('vendorName', s.name);
                  update('vendorAddress', s.address || '');
                  update('vendorGstin', s.gstin || '');
                  update('vendorPan', s.pan || '');
                  if (s.gstin && s.gstin.length >= 2) {
                    update('isInterState', s.gstin.substring(0, 2) !== '33');
                  }
                }}
                onAddNew={() => setShowAddSupplier(true)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Vendor GSTIN</Label>
              <Input value={form.vendorGstin} readOnly placeholder="33AAAAA0000A1Z5" className="h-10 rounded-xl font-mono bg-slate-100/50 dark:bg-slate-800/50 cursor-not-allowed border-slate-200 dark:border-slate-800 text-slate-500" />
            </div>
            <div className="space-y-1.5">
              <Label>Vendor PAN</Label>
              <Input value={form.vendorPan} readOnly placeholder="AAAAA0000A" className="h-10 rounded-xl font-mono bg-slate-100/50 dark:bg-slate-800/50 cursor-not-allowed border-slate-200 dark:border-slate-800 text-slate-500" />
            </div>
            <div className="md:col-span-2 space-y-1.5">
              <Label>Vendor Address</Label>
              <Input value={form.vendorAddress} readOnly placeholder="Full registered address" className="h-10 rounded-xl bg-slate-100/50 dark:bg-slate-800/50 cursor-not-allowed border-slate-200 dark:border-slate-800 text-slate-500" />
            </div>
            <div className="space-y-1.5">
              <Label>Supplier Quotation Ref No</Label>
              <Input
                value={form.supplierQuoteRef}
                disabled={isFinanceLocked}
                onChange={e => update('supplierQuoteRef', e.target.value)}
                placeholder="Quote ref no"
                className="h-10 rounded-xl text-sm"
              />
            </div>
            <DatePicker label="PO Date *" value={form.poDate} onChange={d => update('poDate', d)} placeholder="Select Date" />
          </div>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-2">
            <Truck className="w-4 h-4 text-indigo-500" /> Delivery & Payment
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <DatePicker label="Delivery Date" value={form.deliveryDate} onChange={d => update('deliveryDate', d)} placeholder="Expected delivery" />
            <div className="space-y-1.5">
              <Label>Payment Terms</Label>
              <div className="relative">
                <select value={form.paymentTerms} disabled={isFinanceLocked} onChange={e => update('paymentTerms', e.target.value)} className="w-full h-10 px-3 pr-8 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 disabled:cursor-not-allowed">
                  {['Net 30', 'Net 45', 'Net 60', '100% Advance', '50% Advance', 'LC/Bank'].map(t => <option key={t}>{t}</option>)}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-3 pointer-events-none" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Payment Mode</Label>
              <div className="relative">
                <select value={form.paymentMode} disabled={isFinanceLocked} onChange={e => update('paymentMode', e.target.value)} className="w-full h-10 px-3 pr-8 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 disabled:cursor-not-allowed">
                  {PAYMENT_MODES.map(m => <option key={m}>{m}</option>)}
                </select>
                <ChevronDown className="w-4 h-4 text-slate-400 absolute right-2.5 top-3 pointer-events-none" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Delivery Address</Label>
              <Input value={form.deliveryAddress} onChange={e => update('deliveryAddress', e.target.value)} className="h-10 rounded-xl" />
            </div>
          </div>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-2">
              <Package className="w-4 h-4 text-indigo-500" /> Order Line Items
            </h3>
            {!isFinanceLocked && (
              <Button type="button" variant="outline" size="sm" onClick={addItem} className="h-8 rounded-lg text-xs gap-1 border-indigo-200 dark:border-indigo-900 text-indigo-600 hover:bg-indigo-50">
                <Plus className="w-3.5 h-3.5" /> Add Line
              </Button>
            )}
          </div>

          {form.items.length === 0 ? (
            <div className="text-center py-10 text-slate-400 text-sm border-2 border-dashed border-slate-200 dark:border-slate-700 rounded-xl">
              <Package className="w-8 h-8 mx-auto mb-2 text-slate-300" />
              {poMode === 'direct'
                ? 'No line items yet. Click "+ Add Line" above to add order items.'
                : 'Select a PR to auto-fill items, or switch to Direct PO mode.'}
            </div>
          ) : (
            <div className="space-y-3">
              {form.items.map((item, idx) => {
                const { discountType, discountValue, discountAmount, taxableBase, gstAmount, totalWithGst } = calcTotals(item);
                return (
                  <div key={idx} className="bg-slate-50/60 dark:bg-slate-800/30 rounded-xl p-3 sm:p-4 border border-slate-200/60 dark:border-slate-800/60">
                    <div className="grid grid-cols-1 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                      <div className="space-y-1 sm:col-span-2">
                        <Label className="text-xs">Description <span className="text-rose-500">*</span></Label>
                        <Input value={item.itemDescription} disabled={isFinanceLocked} onChange={e => updateItem(idx, 'itemDescription', e.target.value)} className="h-9 rounded-lg text-sm" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Category</Label>
                        <div className="relative">
                          <select value={item.category || 'IT Equipment'} disabled={isFinanceLocked} onChange={e => handleCategoryChange(idx, e.target.value)} className="w-full h-9 px-2 pr-7 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 disabled:cursor-not-allowed">
                            {Object.keys(CATEGORY_MAP).map(c => <option key={c}>{c}</option>)}
                          </select>
                          <ChevronDown className="w-3 h-3 text-slate-400 absolute right-2 top-3 pointer-events-none" />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">HSN/SAC</Label>
                        <Input value={item.hsnSac} disabled={isFinanceLocked} onChange={e => updateItem(idx, 'hsnSac', e.target.value)} className="h-9 rounded-lg text-sm font-mono" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">UOM</Label>
                        <UniversalUomSelect
                          value={item.unit || 'Nos'}
                          disabled={isFinanceLocked}
                          onChange={val => updateItem(idx, 'unit', val)}
                          size="sm"
                          triggerClassName="h-9 rounded-lg text-sm bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Qty</Label>
                        <Input type="number" min="1" value={item.quantity} disabled={isFinanceLocked} onChange={e => updateItem(idx, 'quantity', e.target.value)} className="h-9 rounded-lg text-sm" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Unit Price (₹) <span className="text-rose-500">*</span></Label>
                        <Input type="number" min="0" step="0.01" value={item.unitPrice} disabled={isFinanceLocked} onChange={e => updateItem(idx, 'unitPrice', e.target.value)} className="h-9 rounded-lg text-sm" />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs text-rose-600 dark:text-rose-400">Discount (Pre-GST)</Label>
                        <LineDiscountInput
                          discountType={discountType}
                          discountValue={item.discountValue !== undefined ? item.discountValue : (discountValue ? String(discountValue) : '')}
                          discountAmount={discountAmount}
                          disabled={isFinanceLocked}
                          onTypeChange={t => updateItem(idx, 'discountType', t)}
                          onValueChange={v => updateItem(idx, 'discountValue', v)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">GST Rate</Label>
                        <div className="relative">
                          <select value={item.gstRate} disabled={isFinanceLocked} onChange={e => updateItem(idx, 'gstRate', Number(e.target.value))} className="w-full h-9 px-2 pr-7 border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-slate-900 text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:opacity-60 disabled:cursor-not-allowed">
                            {GST_RATES.map(r => <option key={r} value={r}>{r}%</option>)}
                          </select>
                          <ChevronDown className="w-3 h-3 text-slate-400 absolute right-2 top-3 pointer-events-none" />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Line Total</Label>
                        <div className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center text-sm font-bold text-indigo-600 dark:text-indigo-400">
                          ₹{totalWithGst.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </div>
                        <p className="text-[10px] text-slate-500 tabular-nums">
                          Base: ₹{taxableBase.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                          {form.applyGst ? ` • GST: ₹${gstAmount.toLocaleString('en-IN', { maximumFractionDigits: 2 })}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 space-y-1">
                      <Label className="text-xs font-semibold text-slate-500">Item Remarks</Label>
                      <Input
                        value={item.remarks || ''}
                        disabled={isFinanceLocked}
                        onChange={e => updateItem(idx, 'remarks', e.target.value)}
                        placeholder="Add line-item remarks, brand/spec notes, delivery instructions..."
                        className="h-9 rounded-lg text-sm bg-white dark:bg-slate-900"
                      />
                    </div>
                    {!isFinanceLocked && form.items.length > 1 && (
                      <div className="flex justify-end mt-2">
                        <button type="button" onClick={() => removeItem(idx)} className="p-1.5 text-rose-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-4">
              <div className="bg-slate-50/50 dark:bg-slate-800/10 p-4 rounded-2xl border border-slate-200/60 dark:border-slate-800/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">GST Applicability</span>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" id="applyGst" disabled={isFinanceLocked} checked={form.applyGst} onChange={e => update('applyGst', e.target.checked)} className="w-4 h-4 rounded accent-indigo-600 border-slate-300 disabled:opacity-60" />
                    <Label htmlFor="applyGst" className="text-xs font-medium cursor-pointer">
                      {form.applyGst ? `Apply GST (${form.isInterState ? 'IGST' : 'CGST + SGST'})` : 'Exempt / No GST'}
                    </Label>
                  </label>
                </div>
                <div className="flex flex-col gap-1.5 border-t border-slate-200/60 dark:border-slate-800/60 pt-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">Supply Type</span>
                    <div className="flex flex-wrap items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg border border-slate-200/50 dark:border-slate-700/50">
                      <button type="button" disabled={isFinanceLocked} onClick={() => handleIsInterStateChange(false)} className={`px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-all disabled:opacity-60 ${!form.isInterState ? 'bg-white dark:bg-slate-900 shadow-sm text-indigo-600 dark:text-indigo-400' : 'text-slate-500 hover:text-slate-700'}`}>
                        Intra-state (CGST+SGST)
                      </button>
                      <button type="button" disabled={isFinanceLocked} onClick={() => handleIsInterStateChange(true)} className={`px-2.5 sm:px-3 py-1 text-[11px] sm:text-xs font-semibold rounded-md transition-all disabled:opacity-60 ${form.isInterState ? 'bg-white dark:bg-slate-900 shadow-sm text-indigo-600 dark:text-indigo-400' : 'text-slate-500 hover:text-slate-700'}`}>
                        Inter-state (IGST)
                      </button>
                    </div>
                  </div>
                  {originalIsInterState !== null && originalIsInterState !== form.isInterState && (
                    <div className="flex items-start gap-2 p-2 bg-amber-50/50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/50 rounded-xl text-[10px] text-amber-700 dark:text-amber-400 mt-1">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>Supply type deviates from original Quotation ({originalIsInterState ? 'Inter-state / IGST' : 'Intra-state / CGST+SGST'})</span>
                    </div>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3">
                <div className="bg-white dark:bg-slate-900 border border-amber-200/60 dark:border-amber-900/30 rounded-xl p-3">
                  <Label className="text-xs font-semibold text-amber-600 dark:text-amber-400">TDS Deduction (₹)</Label>
                  <Input type="number" min="0" step="0.01" value={form.tds} disabled={isFinanceLocked} onChange={e => update('tds', e.target.value)} placeholder="0.00" className="h-8 rounded-lg text-sm mt-1.5" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {chargeFields.map(({ label, key }) => (
                  <ChargeRow
                    key={key}
                    label={label}
                    fieldKey={key}
                    value={form[key]}
                    gstState={chargeGstStates[key]}
                    isInterState={form.isInterState}
                    disabled={isFinanceLocked}
                    onChange={v => update(key, v)}
                    onGstChange={checked => setChargeGstStates(prev => {
                      const current = prev[key] && typeof prev[key] === 'object' ? prev[key] : { applied: false, rate: 18 };
                      return { ...prev, [key]: { ...current, applied: checked } };
                    })}
                    onConfigureGst={() => setActiveChargeGstEdit(key)}
                  />
                ))}
              </div>
            </div>

            <div className="bg-gradient-to-br from-indigo-50 to-violet-50 dark:from-indigo-950/30 dark:to-violet-950/30 rounded-2xl p-4 space-y-2 text-sm h-fit">
              {summaryItems.map(({ label, value, breakdown }) => {
                const formatted = Math.abs(value).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                let textClass = 'text-slate-800 dark:text-slate-200';
                let prefix = '₹';
                if (label.includes('Discount') && value < 0) { textClass = 'text-rose-500 font-bold'; prefix = '-₹'; }
                else if (label === 'TDS Deduction' && value < 0) { textClass = 'text-amber-500 font-bold'; prefix = '-₹'; }
                else if (label === 'Round Off') { if (value > 0) prefix = '+₹'; else if (value < 0) prefix = '-₹'; }
                const hasBreakdown = breakdown && (breakdown.items.length > 0 || breakdown.charges.length > 0);
                return (
                  <div key={label} className="flex justify-between text-slate-600 dark:text-slate-400 items-center relative group">
                    <span className="flex items-center gap-1">
                      {label}
                      {hasBreakdown && (
                        <span className="inline-block relative">
                          <Info className="w-3.5 h-3.5 text-slate-400 hover:text-indigo-600 cursor-pointer transition-colors" />
                          <span className="opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all duration-200 delay-100 absolute z-50 bottom-full mb-1 left-0 w-[min(calc(100vw-2rem),20rem)] sm:w-80 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-850 rounded-2xl shadow-xl p-3.5 sm:p-4 text-xs text-slate-700 dark:text-slate-355 pointer-events-auto">
                            <span className="font-bold text-slate-900 dark:text-white border-b border-slate-100 dark:border-slate-800 pb-1.5 mb-2 flex justify-between items-center">
                              <span>GST Calculation Details</span>
                              <span className="bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 px-1.5 py-0.5 rounded text-[10px] font-black">{breakdown.rate}% Rate Block</span>
                            </span>
                            <span className="space-y-2 block max-h-48 overflow-y-auto scrollbar-thin">
                              {breakdown.items.length > 0 && (
                                <span className="block">
                                  <span className="font-bold text-[10px] uppercase text-indigo-600 dark:text-indigo-400 tracking-wider mb-1 block">Line Items</span>
                                  <span className="space-y-1 block">
                                    {breakdown.items.map((it, idx) => (
                                      <span key={idx} className="flex justify-between items-start border-b border-slate-50 dark:border-slate-800/40 pb-1">
                                        <span className="max-w-[180px] truncate font-medium block" title={it.description}>{it.description}</span>
                                        <span className="text-right block">
                                          <span className="font-mono">₹{it.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                                          <span className="text-[10px] text-slate-450 block font-normal">+ {form.isInterState ? 'IGST' : 'CGST+SGST'}: ₹{it.gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                                        </span>
                                      </span>
                                    ))}
                                  </span>
                                </span>
                              )}
                              {breakdown.charges.length > 0 && (
                                <span className="pt-1 block">
                                  <span className="font-bold text-[10px] uppercase text-indigo-600 dark:text-indigo-400 tracking-wider mb-1 block">Taxable Charges</span>
                                  <span className="space-y-1 block">
                                    {breakdown.charges.map((ch, idx) => (
                                      <span key={idx} className="flex justify-between items-start border-b border-slate-50 dark:border-slate-800/40 pb-1">
                                        <span className="font-medium block">{ch.label}</span>
                                        <span className="text-right block">
                                          <span className="font-mono">₹{ch.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                                          <span className="text-[10px] text-slate-455 block font-normal">+ GST: ₹{ch.gstAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                                        </span>
                                      </span>
                                    ))}
                                  </span>
                                </span>
                              )}
                            </span>
                            <span className="mt-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex justify-between font-bold text-slate-900 dark:text-white block">
                              <span>Total Taxable ({breakdown.rate}%)</span>
                              <span className="font-mono">₹{breakdown.taxable.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                            </span>
                            <span className="mt-1 flex justify-between font-bold text-indigo-600 dark:text-indigo-400 block">
                              <span>Total GST ({breakdown.rate}%)</span>
                              <span className="font-mono">₹{breakdown.gst.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
                            </span>
                          </span>
                        </span>
                      )}
                    </span>
                    <span className={`font-semibold ${textClass}`}>{prefix}{formatted}</span>
                  </div>
                );
              })}
              <div className="pt-2 border-t border-indigo-200 dark:border-indigo-900/50 flex justify-between font-black text-lg text-indigo-700 dark:text-indigo-400">
                <span>PO Total (Rounded)</span>
                <span>₹{grandTotal.toLocaleString('en-IN', { minimumFractionDigits: 2 })}</span>
              </div>
            </div>
          </div>
        </div>

        <div className="border border-slate-200 dark:border-slate-800 rounded-2xl p-3.5 sm:p-5">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
            <Shield className="w-4 h-4 text-indigo-500" /> General Terms & Conditions (GTC)
          </h3>
          <textarea
            value={form.termsAndConditions}
            disabled={isFinanceLocked}
            onChange={e => update('termsAndConditions', e.target.value)}
            rows={12}
            className="w-full border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-xs bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 resize-y font-mono disabled:opacity-80 disabled:cursor-not-allowed"
          />
        </div>

        <div className="flex flex-col sm:flex-row justify-end gap-2.5 sm:gap-3">
          <Button type="button" variant="outline" onClick={onBack} className="w-full sm:w-auto rounded-xl px-6 h-11 order-2 sm:order-1">Cancel</Button>
          <Button type="submit" disabled={mutation.isPending || isReadOnly} className="w-full sm:w-auto rounded-xl px-6 h-11 bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/20 gap-2 cursor-pointer order-1 sm:order-2">
            {mutation.isPending ? (
              <><Loader2 className="w-4 h-4 animate-spin" /> {editPOId ? 'Updating...' : 'Issuing...'}</>
            ) : (
              <><ShoppingCart className="w-4 h-4" /> {editPOId ? 'Update Purchase Order' : 'Issue PO'}</>
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

// ─── Main Purchase Orders View ────────────────────────────────────────────────
export default function PurchaseOrdersView() {
  const user = useAuthStore(s => s.user);
  const isReadOnly = user?.role === 'SUPERVISOR';
  const location = useLocation();
  const navigate = useNavigate();
  const {
    view,
    editId: editPOId,
    openCreate,
    openEdit,
    closeForm,
    discardDraft,
    resumeDraft,
    latestDraftInfo,
  } = useAssetPageSession('orders', user?.id);
  const [search, setSearch] = useState('');
  const [selectedPO, setSelectedPO] = useState(null);
  const [sortBy, setSortBy] = useState('recent');
  const qc = useQueryClient();
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, sortBy]);

  useEffect(() => {
    if (location.state?.openCreate) {
      openCreate();
    }
  }, [location, openCreate]);

  const { data: pos = [], isLoading } = useQuery({
    queryKey: ['asset-pos'],
    queryFn: () => api.get('/asset-management/purchase-orders').then(r => r.data),
  });

  const { data: taxSettings } = useQuery({
    queryKey: ['tax-settings'],
    queryFn: () => api.get('/setup/tax').then(r => r.data),
  });

  const { data: grpos = [] } = useQuery({
    queryKey: ['asset-grpos'],
    queryFn: () => api.get('/asset-management/grpo').then(r => r.data),
  });

  const deleteMutation = useMutation({
    mutationFn: id => api.delete(`/asset-management/orders/${id}`).then(r => r.data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['asset-pos'] });
      qc.invalidateQueries({ queryKey: ['asset-prs'] });
      Swal.fire({
        icon: 'success',
        title: 'Deleted!',
        text: 'Purchase Order has been deleted.',
        timer: 1500,
        showConfirmButton: false,
        customClass: { popup: 'rounded-3xl border border-slate-200' }
      });
    },
    onError: err => Swal.fire({
      icon: 'error',
      title: 'Error',
      text: err.response?.data?.error || 'Failed to delete Purchase Order',
      confirmButtonColor: '#4f46e5'
    })
  });

  const handleDeletePO = (id) => {
    Swal.fire({
      title: 'Are you sure?',
      text: "This will permanently delete this purchase order and revert associated budget allocations.",
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#6b7280',
      confirmButtonText: 'Yes, delete it!'
    }).then((result) => {
      if (result.isConfirmed) {
        deleteMutation.mutate(id);
      }
    });
  };

  const filtered = pos.filter(po =>
    po.poNo?.toLowerCase().includes(search.toLowerCase()) ||
    po.vendorName?.toLowerCase().includes(search.toLowerCase()) ||
    po.prNo?.toLowerCase().includes(search.toLowerCase())
  );

  const sortedAndFiltered = [...filtered].sort((a, b) => {
    if (sortBy === 'recent') return new Date(b.poDate || b.createdAt) - new Date(a.poDate || a.createdAt);
    if (sortBy === 'oldest') return new Date(a.poDate || a.createdAt) - new Date(b.poDate || b.createdAt);
    if (sortBy === 'priceLowHigh') return Number(a.grandTotal || 0) - Number(b.grandTotal || 0);
    if (sortBy === 'priceHighLow') return Number(b.grandTotal || 0) - Number(a.grandTotal || 0);
    if (sortBy === 'alphabetical') return (a.vendorName || '').localeCompare(b.vendorName || '');
    return 0;
  });

  const ITEMS_PER_PAGE = 10;
  const totalPages = Math.ceil(sortedAndFiltered.length / ITEMS_PER_PAGE);
  const paginatedItems = sortedAndFiltered.slice((currentPage - 1) * ITEMS_PER_PAGE, currentPage * ITEMS_PER_PAGE);

  if (view === 'create') return (
    <CreatePOForm
      key={editPOId || location.state?.prefillFromPQ?.id || 'new'}
      onBack={() => {
        navigate(location.pathname, { replace: true, state: {} });
        closeForm();
      }}
      isReadOnly={isReadOnly}
      prefillFromPQ={location.state?.prefillFromPQ}
      editPOId={editPOId}
    />
  );

  const totalValue = pos.reduce((s, p) => s + Number(p.grandTotal || p.items?.reduce((a, i) => a + Number(i.totalWithGst || 0), 0) || 0), 0);
  const openPos = pos.filter(p => ['Approved', 'Sent', 'Partially Received'].includes(p.status)).length;

  return (
    <div className="space-y-6">
      {selectedPO && <PODetailModal po={selectedPO} onClose={() => setSelectedPO(null)} />}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">Purchase Orders</h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">Issue and manage GST-compliant purchase orders (Step 3/8)</p>
        </div>
        {!isReadOnly && (
          <Button onClick={openCreate} className="w-full sm:w-auto justify-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-md shadow-indigo-600/10 h-10 px-5 shrink-0">
            <Plus className="w-4 h-4" /> Issue PO
          </Button>
        )}
      </div>

      <AssetDraftBanner
        draftInfo={latestDraftInfo}
        entityLabel="Purchase Order"
        onResume={resumeDraft}
        onDiscard={discardDraft}
      />

      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-4">
        {[
          { label: 'Total POs', value: pos.length, icon: ShoppingCart, bg: 'bg-indigo-50 dark:bg-indigo-950/30', clr: 'text-indigo-600 dark:text-indigo-400' },
          { label: 'Open POs', value: openPos, icon: FileText, bg: 'bg-amber-50 dark:bg-amber-950/30', clr: 'text-amber-600 dark:text-amber-400' },
          { label: 'Closed', value: pos.filter(p => p.status === 'Closed').length, icon: CheckCircle2, bg: 'bg-emerald-50 dark:bg-emerald-950/30', clr: 'text-emerald-600 dark:text-emerald-400' },
          { label: 'PO Value', value: `₹${(totalValue / 100000).toFixed(1)}L`, icon: Truck, bg: 'bg-violet-50 dark:bg-violet-950/30', clr: 'text-violet-600 dark:text-violet-400' },
        ].map(({ label, value, icon: Icon, bg, clr }) => (
          <div key={label} className="bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800/60 rounded-2xl p-3 sm:p-4 flex items-center gap-2.5 sm:gap-3 shadow-sm min-w-0">
            <div className={`w-9 h-9 sm:w-10 sm:h-10 rounded-xl flex items-center justify-center shrink-0 ${bg} ${clr}`}><Icon className="w-4 h-4 sm:w-5 sm:h-5" /></div>
            <div className="min-w-0">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider truncate">{label}</p>
              <p className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white truncate">{value}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="bg-slate-50/60 dark:bg-slate-800/20 border border-slate-200/60 dark:border-slate-800/60 rounded-2xl p-3 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by PO number, vendor or PR..." className="pl-9 h-9 rounded-xl bg-white dark:bg-slate-900" />
        </div>
        <div className="relative w-full sm:w-64">
          <select value={sortBy} onChange={e => setSortBy(e.target.value)} className="w-full h-9 pl-3 pr-8 border border-slate-200 dark:border-slate-700 rounded-xl bg-white dark:bg-slate-900 text-sm appearance-none focus:outline-none focus:ring-2 focus:ring-indigo-500/20 text-slate-700 dark:text-slate-300">
            <option value="recent">Recent first</option>
            <option value="oldest">Oldest first</option>
            <option value="priceLowHigh">Price: Low to High</option>
            <option value="priceHighLow">Price: High to Low</option>
            <option value="alphabetical">Alphabetical</option>
          </select>
          <ChevronDown className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
        </div>
      </div>

      {/* Mobile & Tablet Card View */}
      <div className="lg:hidden space-y-3.5">
        {isLoading ? (
          Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800/60 rounded-2xl p-4 space-y-3 animate-pulse">
              <Skeleton className="h-4 w-32 rounded" />
              <Skeleton className="h-4 w-3/4 rounded" />
              <Skeleton className="h-8 w-full rounded" />
            </div>
          ))
        ) : sortedAndFiltered.length === 0 ? (
          <div className="px-4 py-16 text-center border border-slate-200/60 dark:border-slate-800/60 rounded-2xl">
            <div className="flex flex-col items-center gap-3">
              <div className="w-14 h-14 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center">
                <ShoppingCart className="w-7 h-7 text-slate-400" />
              </div>
              <div>
                <p className="font-medium text-slate-700 dark:text-slate-300">No purchase orders yet</p>
                <p className="text-xs text-slate-400 mt-1">Issue a PO directly from an approved PR</p>
              </div>
            </div>
          </div>
        ) : (
          paginatedItems.map(po => {
            const total = Number(po.grandTotal || po.items?.reduce((s, i) => s + Number(i.totalWithGst || 0), 0) || 0);
            const hasGrpo = grpos.some(g => g.poNo === po.poNo);
            return (
              <div key={po.id} className="bg-white dark:bg-slate-900 border border-slate-200/60 dark:border-slate-800/60 rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <button onClick={() => setSelectedPO(po)} className="font-mono font-bold text-indigo-650 dark:text-indigo-400 text-sm hover:underline break-all text-left">
                      {po.poNo}
                    </button>
                    <div className="font-semibold text-slate-800 dark:text-slate-200 text-xs mt-0.5 break-words">{po.vendorName}</div>
                  </div>
                  <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border shrink-0 ${STATUS_STYLES[po.status] || STATUS_STYLES.Draft}`}>{po.status}</span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 py-2 border-y border-slate-100 dark:border-slate-800/60 text-xs">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Grand Total</span>
                    <span className="font-bold text-slate-900 dark:text-white font-mono">₹{total.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">PR Ref.</span>
                    <span className="font-mono text-slate-600 dark:text-slate-300 break-all">{po.prNo || '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Items / Terms</span>
                    <span className="text-slate-600 dark:text-slate-300">{po.items?.length || 0} items • {po.paymentTerms}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">PO Date</span>
                    <span className="text-slate-600 dark:text-slate-300">{po.poDate ? format(new Date(po.poDate), 'dd MMM yyyy') : '—'}</span>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400 uppercase block">Delivery Date</span>
                    <span className="text-slate-600 dark:text-slate-300">{po.deliveryDate ? format(new Date(po.deliveryDate), 'dd MMM yyyy') : '—'}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-1.5">
                  <Button variant="ghost" size="icon" onClick={() => setSelectedPO(po)} className="h-8 w-8 rounded-lg text-slate-400 hover:text-indigo-600" title="View PO"><Eye className="w-4 h-4" /></Button>
                  {!isReadOnly && (
                    <>
                      <Button variant="ghost" size="icon" onClick={() => openEdit(po.id)} disabled={hasGrpo} className="h-8 w-8 rounded-lg text-slate-400 hover:text-amber-600 disabled:opacity-40" title={hasGrpo ? 'Cannot edit: GRPO already created' : 'Edit PO'}><Edit className="w-4 h-4" /></Button>
                      <Button variant="ghost" size="icon" onClick={() => handleDeletePO(po.id)} disabled={hasGrpo} className="h-8 w-8 rounded-lg text-slate-400 hover:text-rose-600 disabled:opacity-40" title={hasGrpo ? 'Cannot delete: GRPO already created' : 'Delete PO'}><Trash2 className="w-4 h-4" /></Button>
                    </>
                  )}
                  <Button variant="ghost" size="icon" onClick={() => handleDownloadPOPDF(po, true, taxSettings)} className="h-8 w-8 rounded-lg text-slate-400 hover:text-indigo-600" title="Print PO"><Printer className="w-4 h-4" /></Button>
                  <Button variant="ghost" size="icon" onClick={() => handleDownloadPOPDF(po, false, taxSettings)} className="h-8 w-8 rounded-lg text-slate-400 hover:text-indigo-600" title="Download PDF"><Download className="w-4 h-4" /></Button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="hidden lg:block overflow-x-auto rounded-2xl border border-slate-200/60 dark:border-slate-800/60">
        <table className="w-full text-sm">
          <thead className="bg-slate-50/80 dark:bg-slate-800/50">
            <tr>
              {['PO No.', 'PR Ref.', 'Vendor', 'PO Date', 'Delivery Date', 'Items', 'Grand Total (₹)', 'Payment Terms', 'Status', 'Actions'].map(h => (
                <th key={h} className="px-4 py-3 text-left text-xs font-bold text-slate-500 uppercase tracking-wider">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
            {isLoading ? Array.from({ length: 3 }).map((_, i) => (
              <tr key={i}>{Array.from({ length: 10 }).map((_, j) => <td key={j} className="px-4 py-3"><Skeleton className="h-4 w-full rounded" /></td>)}</tr>
            )) : sortedAndFiltered.length === 0 ? (
              <tr><td colSpan={10} className="px-4 py-16 text-center">
                <div className="flex flex-col items-center gap-3">
                  <div className="w-14 h-14 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center">
                    <ShoppingCart className="w-7 h-7 text-slate-400" />
                  </div>
                  <div>
                    <p className="font-medium text-slate-700 dark:text-slate-300">No purchase orders yet</p>
                    <p className="text-xs text-slate-400 mt-1">Issue a PO directly from an approved PR</p>
                  </div>
                </div>
              </td></tr>
            ) : paginatedItems.map(po => {
              const total = Number(po.grandTotal || po.items?.reduce((s, i) => s + Number(i.totalWithGst || 0), 0) || 0);
              return (
                <tr key={po.id} className="hover:bg-slate-50/60 dark:hover:bg-slate-800/30 transition-colors">
                  <td className="px-4 py-3">
                    <button onClick={() => setSelectedPO(po)} className="font-mono font-bold text-indigo-650 dark:text-indigo-400 text-xs hover:underline">{po.poNo}</button>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-500">{po.prNo || '—'}</td>
                  <td className="px-4 py-3 font-semibold text-slate-800 dark:text-slate-200">{po.vendorName}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{po.poDate ? format(new Date(po.poDate), 'dd MMM yyyy') : '—'}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{po.deliveryDate ? format(new Date(po.deliveryDate), 'dd MMM yyyy') : '—'}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-400">{po.items?.length || 0}</td>
                  <td className="px-4 py-3 font-bold text-slate-900 dark:text-white">₹{total.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{po.paymentTerms}</td>
                  <td className="px-4 py-3">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-bold border ${STATUS_STYLES[po.status] || STATUS_STYLES.Draft}`}>{po.status}</span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-1">
                      <Button variant="ghost" size="icon" onClick={() => setSelectedPO(po)} className="h-8 w-8 rounded-lg text-slate-400 hover:text-indigo-600" title="View PO"><Eye className="w-4 h-4" /></Button>
                      {!isReadOnly && (
                        <>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => openEdit(po.id)}
                            disabled={grpos.some(g => g.poNo === po.poNo)}
                            className="h-8 w-8 rounded-lg text-slate-400 hover:text-amber-600 disabled:opacity-40"
                            title={grpos.some(g => g.poNo === po.poNo) ? "Cannot edit: GRPO already created" : "Edit PO"}
                          >
                            <Edit className="w-4 h-4" />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDeletePO(po.id)}
                            disabled={grpos.some(g => g.poNo === po.poNo)}
                            className="h-8 w-8 rounded-lg text-slate-400 hover:text-rose-600 disabled:opacity-40"
                            title={grpos.some(g => g.poNo === po.poNo) ? "Cannot delete: GRPO already created" : "Delete PO"}
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </>
                      )}
                      <Button variant="ghost" size="icon" onClick={() => handleDownloadPOPDF(po, true, taxSettings)} className="h-8 w-8 rounded-lg text-slate-400 hover:text-indigo-600" title="Print PO"><Printer className="w-4 h-4" /></Button>
                      <Button variant="ghost" size="icon" onClick={() => handleDownloadPOPDF(po, false, taxSettings)} className="h-8 w-8 rounded-lg text-slate-400 hover:text-indigo-600" title="Download PDF"><Download className="w-4 h-4" /></Button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {totalPages > 1 && (
        <div className="mt-4 border-t border-slate-100 dark:border-slate-800 pt-4 flex justify-center overflow-x-auto max-w-full">
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            onPageChange={setCurrentPage}
          />
        </div>
      )}
    </div>
  );
}
