import { useState, useRef } from 'react';
import {
  CreditCard, Banknote, Landmark, Smartphone, FileText, Wallet,
  UploadCloud, X, Trash2, Edit, AlertCircle, CheckCircle2,
  Camera, Plus, Calendar, Clock, RotateCcw, ZoomIn, Loader2
} from 'lucide-react';
import { format } from 'date-fns';
import Swal from 'sweetalert2';
import { api } from '@/lib/axios';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  ACTIVE_PAYMENT_MODES,
  resolvePaymentImageUrl,
  compressImage,
  LiveCameraModal,
  ImagePreviewModal,
} from '@/modules/purchase/components/PaymentFieldsSection';

const MODE_ICONS = {
  CASH: Banknote,
  BANK_TRANSFER: Landmark,
  UPI: Smartphone,
  CHEQUE: FileText,
  CARD: CreditCard,
  OTHER: Wallet,
};

function toDateTimeLocalString(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatPaymentDateTime(dateInput) {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return format(d, 'dd-MM-yyyy, hh:mm a');
  } catch {
    return String(dateInput);
  }
}

function getInitialInstallments(inv) {
  if (!inv) return [];
  if (Array.isArray(inv.paymentHistory) && inv.paymentHistory.length > 0) {
    return inv.paymentHistory.map((item, idx) => ({
      ...item,
      id: item.id || `inst_${idx + 1}_${Date.now()}`,
      amount: Number(item.amount || 0),
    }));
  }
  const total = Number(inv.grandTotal || inv.invoiceTotal || inv.netPayable || 0);
  const paidVal = Number(inv.paidAmount ?? (inv.paymentStatus === 'PAID' ? total : 0));
  if (paidVal > 0) {
    return [{
      id: `legacy-${inv.id || '1'}`,
      amount: paidVal,
      paymentDate: inv.paymentDate || inv.createdAt || new Date().toISOString(),
      paymentMode: 'BANK_TRANSFER',
      paymentRef: inv.paymentRef || '',
      paymentImage: inv.paymentImage || null,
      paymentNotes: inv.paymentNotes || 'Initial settlement',
      createdAt: inv.paymentDate || inv.createdAt || new Date().toISOString(),
    }];
  }
  return [];
}

const fmtInr = (val) =>
  `₹${Number(val || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

export default function AssetInvoicePaymentModal({ invoice, onClose, onUpdated }) {
  const totalPayable = Number(invoice?.grandTotal || invoice?.invoiceTotal || invoice?.netPayable || 0);
  const [installments, setInstallments] = useState(() => getInitialInstallments(invoice));
  const [editingId, setEditingId] = useState(null);

  const [instAmount, setInstAmount] = useState(() => {
    const list = getInitialInstallments(invoice);
    const paidSum = list.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const dueSum = Math.max(0, Math.round((totalPayable - paidSum) * 100) / 100);
    return list.length === 0 && dueSum > 0 ? dueSum.toFixed(2) : '';
  });
  const [instDateTime, setInstDateTime] = useState(() => toDateTimeLocalString(new Date()));
  const [instMode, setInstMode] = useState('BANK_TRANSFER');
  const [instRef, setInstRef] = useState('');
  const [instImage, setInstImage] = useState(null);
  const [instNotes, setInstNotes] = useState('');
  const [compressionInfo, setCompressionInfo] = useState(null);
  const [isCompressing, setIsCompressing] = useState(false);
  const [showLiveCamera, setShowLiveCamera] = useState(false);
  const [zoomImageSrc, setZoomImageSrc] = useState(null);
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const fileInputRef = useRef(null);

  const committedPaid = installments.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const parsedInputAmt = parseFloat(instAmount);
  const pendingInputAmt = !Number.isNaN(parsedInputAmt) && parsedInputAmt > 0 ? parsedInputAmt : 0;
  const editingOldAmt = editingId ? Number(installments.find((i) => i.id === editingId)?.amount || 0) : 0;
  const liveDiff = editingId ? pendingInputAmt - editingOldAmt : pendingInputAmt;

  const totalPaid = Math.max(0, Math.round((committedPaid + liveDiff) * 100) / 100);
  const balanceDue = Math.max(0, Math.round((totalPayable - totalPaid) * 100) / 100);
  const paidPct = totalPayable > 0 ? Math.min(100, Math.round((totalPaid / totalPayable) * 100)) : 0;

  let settlementStatus = 'UNPAID';
  if (totalPayable > 0 && totalPaid >= totalPayable - 0.01) settlementStatus = 'PAID';
  else if (totalPaid > 0) settlementStatus = 'PARTIALLY_PAID';

  const statusBadge =
    settlementStatus === 'PAID'
      ? { label: 'FULLY PAID', cls: 'bg-emerald-100 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800' }
      : settlementStatus === 'PARTIALLY_PAID'
      ? { label: 'PARTIAL PAID', cls: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800' }
      : { label: 'UNPAID', cls: 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800' };

  const resetFormFields = () => {
    setEditingId(null);
    setInstAmount('');
    setInstDateTime(toDateTimeLocalString(new Date()));
    setInstMode('BANK_TRANSFER');
    setInstRef('');
    setInstImage(null);
    setInstNotes('');
    setCompressionInfo(null);
    setFormError('');
  };

  const handleSelectForEdit = (item) => {
    setEditingId(item.id);
    setInstAmount(String(item.amount || ''));
    setInstDateTime(toDateTimeLocalString(item.paymentDate || new Date()));
    setInstMode(item.paymentMode || 'BANK_TRANSFER');
    setInstRef(item.paymentRef || '');
    setInstImage(item.paymentImage || null);
    setInstNotes(item.paymentNotes || '');
    setCompressionInfo(null);
    setFormError('');
  };

  const processImageFile = async (file) => {
    if (!file) return;
    setIsCompressing(true);
    setFormError('');
    try {
      const result = await compressImage(file);
      setInstImage(result.dataUrl);
      setCompressionInfo({
        originalKB: result.originalKB,
        compressedKB: result.compressedKB,
        savedPercent: result.savedPercent,
      });
    } catch {
      const reader = new FileReader();
      reader.onload = (ev) => setInstImage(ev.target.result);
      reader.readAsDataURL(file);
    } finally {
      setIsCompressing(false);
    }
  };

  const handleSaveInstallment = () => {
    setFormError('');
    const amt = parseFloat(instAmount);
    if (Number.isNaN(amt) || amt <= 0) {
      setFormError('Please enter a valid installment amount greater than ₹0.');
      return;
    }
    if (!instDateTime) {
      setFormError('Please select payment date and time.');
      return;
    }

    if (editingId) {
      setInstallments((prev) =>
        prev.map((item) =>
          item.id === editingId
            ? {
                ...item,
                amount: Math.round(amt * 100) / 100,
                paymentDate: new Date(instDateTime).toISOString(),
                paymentMode: instMode,
                paymentRef: instRef.trim() || null,
                paymentImage: instImage,
                paymentNotes: instNotes.trim() || null,
                updatedAt: new Date().toISOString(),
              }
            : item
        )
      );
    } else {
      setInstallments((prev) => [
        ...prev,
        {
          id: `inst_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          amount: Math.round(amt * 100) / 100,
          paymentDate: new Date(instDateTime).toISOString(),
          paymentMode: instMode,
          paymentRef: instRef.trim() || null,
          paymentImage: instImage,
          paymentNotes: instNotes.trim() || null,
          createdAt: new Date().toISOString(),
        },
      ]);
    }
    resetFormFields();
  };

  const handleDeleteInstallment = (idToDelete) => {
    Swal.fire({
      title: 'Remove Installment?',
      text: 'Remaining balance due will be recalculated.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Yes, remove',
    }).then((result) => {
      if (result.isConfirmed) {
        if (editingId === idToDelete) resetFormFields();
        setInstallments((prev) => prev.filter((item) => item.id !== idToDelete));
      }
    });
  };

  const handleResetToUnpaid = () => {
    Swal.fire({
      title: 'Mark Invoice as Unpaid?',
      text: 'This clears all installment entries and resets paid amount to ₹0.00.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d97706',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Yes, reset to Unpaid',
    }).then(async (result) => {
      if (!result.isConfirmed) return;
      setIsSubmitting(true);
      try {
        const res = await api.patch(`/asset-management/ap-invoices/${invoice.id}/payment`, {
          installmentAction: 'UNPAID',
          paymentStatus: 'UNPAID',
          paidAmount: 0,
          paymentHistory: [],
        });
        Swal.fire({
          toast: true,
          position: 'top-end',
          icon: 'info',
          title: 'Invoice Marked Unpaid',
          text: `Settlement cleared for ${invoice.apInvoiceNo || invoice.vendorInvoiceNo}`,
          showConfirmButton: false,
          timer: 2500,
        });
        if (onUpdated) onUpdated(res.data);
        if (onClose) onClose();
      } catch (err) {
        setFormError(err.response?.data?.error || 'Failed to reset to unpaid.');
      } finally {
        setIsSubmitting(false);
      }
    });
  };

  const handleFinalSubmit = async () => {
    setFormError('');
    let finalInstallments = [...installments];
    const pendingAmount = parseFloat(instAmount);

    if (!Number.isNaN(pendingAmount) && pendingAmount > 0) {
      if (editingId) {
        finalInstallments = finalInstallments.map((item) =>
          item.id === editingId
            ? {
                ...item,
                amount: Math.round(pendingAmount * 100) / 100,
                paymentDate: instDateTime ? new Date(instDateTime).toISOString() : new Date().toISOString(),
                paymentMode: instMode || 'BANK_TRANSFER',
                paymentRef: instRef.trim() || null,
                paymentImage: instImage || null,
                paymentNotes: instNotes.trim() || null,
                updatedAt: new Date().toISOString(),
              }
            : item
        );
      } else {
        finalInstallments.push({
          id: `inst_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
          amount: Math.round(pendingAmount * 100) / 100,
          paymentDate: instDateTime ? new Date(instDateTime).toISOString() : new Date().toISOString(),
          paymentMode: instMode || 'BANK_TRANSFER',
          paymentRef: instRef.trim() || null,
          paymentImage: instImage || null,
          paymentNotes: instNotes.trim() || null,
          createdAt: new Date().toISOString(),
        });
      }
    }

    if (finalInstallments.length === 0) {
      setFormError('Enter an installment amount before saving, or click "Reset to Unpaid".');
      return;
    }

    const roundedPaid = Math.round(finalInstallments.reduce((s, h) => s + (Number(h.amount) || 0), 0) * 100) / 100;
    const finalStatus =
      totalPayable > 0 && roundedPaid >= totalPayable - 0.01
        ? 'PAID'
        : roundedPaid > 0
        ? 'PARTIALLY_PAID'
        : 'UNPAID';

    setIsSubmitting(true);
    try {
      const res = await api.patch(`/asset-management/ap-invoices/${invoice.id}/payment`, {
        paymentStatus: finalStatus,
        paidAmount: roundedPaid,
        paymentHistory: finalInstallments,
      });
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: 'success',
        title: `Settlement Updated for ${invoice.apInvoiceNo || invoice.vendorInvoiceNo}`,
        html: `<span class="text-xs">Status: <b>${finalStatus.replace('_', ' ')}</b> · Paid: <b>${fmtInr(roundedPaid)}</b> (${finalInstallments.length} installment${finalInstallments.length === 1 ? '' : 's'})</span>`,
        showConfirmButton: false,
        timer: 3500,
        timerProgressBar: true,
      });
      if (onUpdated) onUpdated(res.data);
      if (onClose) onClose();
    } catch (err) {
      setFormError(err.response?.data?.error || 'Failed to update payment settlement.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const modesList = ACTIVE_PAYMENT_MODES || [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-2 sm:p-4" onClick={onClose}>
      <div
        className="bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b border-slate-100 dark:border-slate-800 flex items-start justify-between gap-3 bg-gradient-to-r from-indigo-50/60 via-white to-white dark:from-indigo-950/30 dark:via-slate-900 dark:to-slate-900">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-100 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-300 flex items-center justify-center shrink-0">
              <CreditCard className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Update Payment Settlement
                </h3>
                <span className="px-2 py-0.5 rounded-md bg-indigo-100 text-indigo-700 dark:bg-indigo-900/60 dark:text-indigo-300 font-mono text-xs font-bold">
                  {invoice?.apInvoiceNo || invoice?.vendorInvoiceNo}
                </span>
                <span className={`px-2 py-0.5 rounded-full border text-[10px] font-extrabold uppercase tracking-wider ${statusBadge.cls}`}>
                  {statusBadge.label}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-0.5 truncate">
                Vendor: <strong className="text-slate-700 dark:text-slate-300">{invoice?.vendorName}</strong>
                {invoice?.vendorInvoiceNo ? ` • Inv #${invoice.vendorInvoiceNo}` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {/* 3 Summary Cards + Progress Bar */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Total Payable</p>
              <p className="text-lg font-black text-slate-900 dark:text-white font-mono mt-0.5">{fmtInr(totalPayable)}</p>
            </div>
            <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 p-3.5 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">Amount Paid</p>
              <p className="text-lg font-black text-emerald-700 dark:text-emerald-300 font-mono mt-0.5">{fmtInr(totalPaid)}</p>
            </div>
            <div className="rounded-2xl border border-rose-200/80 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 p-3.5 text-center">
              <p className="text-[10px] font-bold uppercase tracking-wider text-rose-500 dark:text-rose-400">Balance Due</p>
              <p className="text-lg font-black text-rose-700 dark:text-rose-300 font-mono mt-0.5">{fmtInr(balanceDue)}</p>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px] font-semibold text-slate-500">
              <span>Settlement Progress</span>
              <span className="font-mono">{paidPct}% settled</span>
            </div>
            <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  paidPct >= 100 ? 'bg-emerald-500' : paidPct > 0 ? 'bg-amber-500' : 'bg-slate-300'
                }`}
                style={{ width: `${paidPct}%` }}
              />
            </div>
          </div>

          {formError && (
            <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-900 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{formError}</span>
            </div>
          )}

          {/* Record / Edit Installment Card */}
          <div className="rounded-2xl border border-indigo-100 dark:border-indigo-900/60 bg-gradient-to-br from-indigo-50/40 via-white to-white dark:from-indigo-950/20 dark:via-slate-900 dark:to-slate-900 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-indigo-600" />
                <span className="text-xs font-black uppercase tracking-wider text-slate-800 dark:text-slate-100">
                  {editingId ? 'Edit Payment Installment' : 'Record Payment Installment'}
                </span>
              </div>
              {editingId ? (
                <button type="button" onClick={resetFormFields} className="text-[11px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
                  Cancel Edit
                </button>
              ) : (
                balanceDue > 0 && (
                  <button
                    type="button"
                    onClick={() => setInstAmount(balanceDue.toFixed(2))}
                    className="text-[11px] font-bold text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
                  >
                    Fill Balance ({fmtInr(balanceDue)})
                  </button>
                )
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold">Installment Amount (₹) <span className="text-rose-500">*</span></Label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">₹</span>
                  <Input
                    type="number"
                    min="0"
                    step="0.01"
                    value={instAmount}
                    onChange={(e) => setInstAmount(e.target.value)}
                    placeholder="0.00"
                    className="pl-7 h-10 rounded-xl font-mono font-bold bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5 text-indigo-500" /> Payment Date &amp; Exact Time *
                </Label>
                <Input
                  type="datetime-local"
                  value={instDateTime}
                  onChange={(e) => setInstDateTime(e.target.value)}
                  className="h-10 rounded-xl font-mono text-xs bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {/* Payment Mode Grid */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-xs font-bold">Payment Mode / Channel</Label>
                <span className="text-[10px] font-medium text-slate-400">Choose mode</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {modesList.map((m) => {
                  const key = m.id || m.value;
                  const label = m.label || key;
                  const Icon = MODE_ICONS[key] || Wallet;
                  const active = instMode === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setInstMode(key)}
                      className={`h-10 px-2.5 rounded-xl border text-left flex items-center gap-2 text-xs font-semibold transition-all cursor-pointer ${
                        active
                          ? 'border-indigo-500 bg-indigo-50/80 text-indigo-700 ring-2 ring-indigo-500/20 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-500'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-300 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-300'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`} />
                      <span className="truncate">{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold">Reference / UTR / Transaction No. <span className="text-slate-400 font-normal">Optional</span></Label>
                <Input
                  value={instRef}
                  onChange={(e) => setInstRef(e.target.value)}
                  placeholder="Bank UTR / Transaction No."
                  className="h-9 rounded-xl font-mono text-xs bg-white dark:bg-slate-950"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold">Installment Notes &amp; Remarks <span className="text-slate-400 font-normal">Optional</span></Label>
                <Input
                  value={instNotes}
                  onChange={(e) => setInstNotes(e.target.value)}
                  placeholder="E.g. 50% advance via HDFC..."
                  className="h-9 rounded-xl text-xs bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            {/* Receipt Upload / Camera */}
            <div className="space-y-2">
              <Label className="text-xs font-bold">Receipt Photo / Voucher for this Installment</Label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) processImageFile(file);
                  e.target.value = '';
                }}
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setShowLiveCamera(true)}
                  className="h-9 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-emerald-100/70 transition-colors cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" /> Take Camera Photo
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={isCompressing}
                  className="h-9 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-indigo-50/50 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300 text-xs font-bold flex items-center justify-center gap-1.5 hover:bg-indigo-100/70 transition-colors cursor-pointer"
                >
                  {isCompressing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <UploadCloud className="w-3.5 h-3.5" />}
                  {isCompressing ? 'Compressing...' : 'Upload Receipt'}
                </button>
              </div>
              {instImage && (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-2">
                  <button
                    type="button"
                    onClick={() => setZoomImageSrc(resolvePaymentImageUrl(instImage))}
                    className="flex items-center gap-2 min-w-0 text-xs font-semibold text-indigo-600 hover:underline"
                  >
                    <img
                      src={resolvePaymentImageUrl(instImage)}
                      alt="Receipt preview"
                      className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-slate-700 shrink-0"
                    />
                    <span className="truncate flex items-center gap-1">
                      <ZoomIn className="w-3.5 h-3.5" /> Preview Receipt
                      {compressionInfo ? ` (${compressionInfo.compressedKB}KB, -${compressionInfo.savedPercent}%)` : ''}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => { setInstImage(null); setCompressionInfo(null); }}
                    className="p-1 text-rose-500 hover:bg-rose-50 rounded-lg"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-1">
              <Button
                type="button"
                onClick={handleSaveInstallment}
                className="h-9 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold gap-1.5 px-4 shadow-sm"
              >
                <Plus className="w-3.5 h-3.5" />
                {editingId ? 'Update Installment' : 'Add This Installment Payment'}
              </Button>
            </div>
          </div>

          {/* Installments Log */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                Payment Installments Log ({installments.length})
              </span>
              <span className="text-[11px] text-slate-400">Click Edit to modify any payment or receipt</span>
            </div>

            {installments.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/20 py-6 text-center text-xs text-slate-400">
                No installments added yet. Enter an amount above to settle fully or partially.
              </div>
            ) : (
              <div className="space-y-2">
                {installments.map((item, idx) => (
                  <div
                    key={item.id}
                    className={`rounded-xl border p-3 flex flex-wrap items-center justify-between gap-3 transition-colors ${
                      editingId === item.id
                        ? 'border-indigo-400 bg-indigo-50/50 dark:bg-indigo-950/30 dark:border-indigo-700'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="w-6 h-6 rounded-full bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-black text-sm text-emerald-700 dark:text-emerald-400">
                            {fmtInr(item.amount)}
                          </span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                            {item.paymentMode || 'BANK_TRANSFER'}
                          </span>
                          {item.paymentRef && (
                            <span className="font-mono text-[10px] text-slate-500">Ref: {item.paymentRef}</span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[10.5px] text-slate-400 mt-0.5">
                          <span className="inline-flex items-center gap-1">
                            <Calendar className="w-3 h-3" /> {formatPaymentDateTime(item.paymentDate)}
                          </span>
                          {item.paymentNotes && <span className="italic truncate max-w-[260px]">• {item.paymentNotes}</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {item.paymentImage && (
                        <button
                          type="button"
                          onClick={() => setZoomImageSrc(resolvePaymentImageUrl(item.paymentImage))}
                          className="p-1.5 rounded-lg text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                          title="View Receipt"
                        >
                          <ZoomIn className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleSelectForEdit(item)}
                        className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/50"
                        title="Edit Installment"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteInstallment(item.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/50"
                        title="Delete Installment"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/90 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleResetToUnpaid}
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 text-xs font-bold text-rose-500 hover:text-rose-600 disabled:opacity-40 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" /> Reset to Unpaid
          </button>

          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" onClick={onClose} className="h-9 rounded-xl text-xs font-bold px-4">
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleFinalSubmit}
              disabled={isSubmitting}
              className="h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-4 gap-1.5 shadow-sm"
            >
              {isSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
              {isSubmitting ? 'Saving...' : `Save & Settle (${fmtInr(totalPaid)})`}
            </Button>
          </div>
        </div>
      </div>

      {showLiveCamera && (
        <LiveCameraModal
          onCapture={(result) => {
            const capturedUrl = typeof result === 'string' ? result : result?.dataUrl;
            if (capturedUrl) {
              setInstImage(capturedUrl);
              if (result && typeof result === 'object' && result.compressedKB) {
                setCompressionInfo({
                  originalKB: result.originalKB,
                  compressedKB: result.compressedKB,
                  savedPercent: result.savedPercent,
                });
              }
            }
            setShowLiveCamera(false);
          }}
          onClose={() => setShowLiveCamera(false)}
        />
      )}

      {zoomImageSrc && (
        <ImagePreviewModal
          src={zoomImageSrc}
          onClose={() => setZoomImageSrc(null)}
        />
      )}
    </div>
  );
}
