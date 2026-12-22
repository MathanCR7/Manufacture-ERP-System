import { useState } from 'react';
import { X, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/axios';
import Swal from 'sweetalert2';
import SupplierFormFields from '@/components/forms/SupplierFormFields';
import {
  GSTIN_REGEX,
  createEmptySupplierFormState,
  validateAndBuildSupplierPayload,
} from '@/utils/supplierFormUtils';

export default function QuickAddSupplierModal({ onAdded, onClose }) {
  const [form, setForm] = useState(() => createEmptySupplierFormState());
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isVerifyingGstin, setIsVerifyingGstin] = useState(false);

  const handleClearError = (key) => {
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleVerifyGSTIN = async () => {
    const cleanGstin = String(form.gstin || '').trim().toUpperCase();
    if (!cleanGstin) {
      Swal.fire({
        icon: 'warning',
        title: 'GSTIN Required',
        text: 'Please enter a GSTIN to verify.',
        confirmButtonColor: '#4f46e5',
      });
      return;
    }
    if (!GSTIN_REGEX.test(cleanGstin)) {
      Swal.fire({
        icon: 'error',
        title: 'Invalid GSTIN Format',
        text: 'Standard GSTIN format: 2-digit State Code + 10-char PAN + Entity Digit + Z + Check Digit (15 characters total).',
        confirmButtonColor: '#4f46e5',
      });
      return;
    }

    setIsVerifyingGstin(true);
    try {
      const res = await api.get(`/asset-management/verify-gstin/${cleanGstin}`);
      const data = res.data;

      const isLive = data.source === 'live';
      const statusBadge =
        data.status?.toLowerCase() === 'active'
          ? `<span style="background:#d1fae5;color:#065f46;padding:2px 10px;border-radius:999px;font-weight:700;font-size:11px;">✓ ${data.status?.toUpperCase() || 'ACTIVE'}</span>`
          : `<span style="background:#fee2e2;color:#991b1b;padding:2px 10px;border-radius:999px;font-weight:700;font-size:11px;">✗ ${data.status?.toUpperCase() || 'UNKNOWN'}</span>`;

      const row = (label, value) =>
        value
          ? `<tr><td style="color:#6b7280;font-size:11px;padding:5px 0;text-align:left;width:48%;">${label}</td><td style="font-size:12px;font-weight:600;color:#111827;text-align:right;">${value}</td></tr>`
          : '';

      const tableHtml = `
        <div style="text-align:left">
          ${data.warning ? `<div style="background:#fef9c3;border:1px solid #fde68a;border-radius:8px;padding:8px 12px;font-size:11px;color:#92400e;margin-bottom:12px;">⚠️ ${data.warning}</div>` : ''}
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <code style="font-size:13px;font-weight:700;color:#4f46e5;letter-spacing:1px;">${data.gstin}</code>
            ${statusBadge}
          </div>
          <table style="width:100%;border-collapse:collapse;">
            ${row('Legal Name', data.legalName || '<span style="color:#9ca3af;font-style:italic;">Not available (live API required)</span>')}
            ${row('Trade Name', data.tradeName && data.tradeName !== data.legalName ? data.tradeName : '')}
            ${row('PAN', data.pan)}
            ${row('State', `${data.state} (${data.stateCode})`)}
            ${row('Constitution', data.constitutionOfBusiness)}
            ${row('Taxpayer Type', data.taxpayerType)}
            ${row('Registration Date', data.registrationDate)}
            ${row('Last Updated', data.lastUpdatedDate)}
            ${row('Principal Address', data.principalAddress || '<span style="color:#9ca3af;font-style:italic;">Not available (live API required)</span>')}
          </table>
          <div style="margin-top:12px;font-size:10px;color:#9ca3af;text-align:center;">
            ${isLive ? '🟢 Live data from GST Portal' : '🔵 Parsed from GSTIN format (offline mode)'}
          </div>
        </div>
      `;

      const result = await Swal.fire({
        title: '<span style="font-size:15px;">🔍 GST Registry Verification</span>',
        html: tableHtml,
        showCancelButton: true,
        confirmButtonText: 'Apply Details to Form',
        cancelButtonText: 'Close',
        confirmButtonColor: '#4f46e5',
        cancelButtonColor: '#6b7280',
        customClass: {
          popup: 'rounded-2xl',
          htmlContainer: 'text-left',
        },
        width: '500px',
      });

      if (result.isConfirmed) {
        setForm((prev) => ({
          ...prev,
          gstin: cleanGstin,
          pan: data.pan ? String(data.pan).toUpperCase() : prev.pan,
          name: data.legalName || prev.name,
          addressLine1: data.principalAddress || prev.addressLine1,
          deliveryAddressLine1: prev.sameAsDeliveryAddress
            ? data.principalAddress || prev.addressLine1
            : prev.deliveryAddressLine1,
        }));
      }
    } catch (err) {
      console.error('GSTIN verification error:', err);
      Swal.fire({
        icon: 'error',
        title: 'Verification Failed',
        text: err.response?.data?.error || err.message || 'Unable to verify GSTIN. Please try again.',
        confirmButtonColor: '#ef4444',
      });
    } finally {
      setIsVerifyingGstin(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const check = validateAndBuildSupplierPayload(form);
    if (!check.ok) {
      setErrors(check.errors);
      Swal.fire({
        icon: 'error',
        title: 'Validation Error',
        text: check.firstError,
        confirmButtonColor: '#4f46e5',
      });
      return;
    }

    setErrors({});
    setIsSubmitting(true);
    try {
      const res = await api.post('/parties/suppliers', check.payload);
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-extrabold text-sm text-slate-800 dark:text-slate-100">Supplier Registered!</span>`,
        html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Supplier "${res.data.name}" has been registered successfully.</p>`,
        icon: 'success',
        iconColor: '#10b981',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 3500,
        timerProgressBar: true,
        background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
        color: isDark ? '#f8fafc' : '#0f172a',
        showClass: { popup: 'animate__animated animate__slideInRight animate__faster' },
        hideClass: { popup: 'animate__animated animate__fadeOutRight animate__faster' },
        customClass: {
          popup: 'rounded-2xl border border-emerald-100 dark:border-emerald-950 shadow-xl backdrop-blur-md p-4',
          timerProgressBar: 'bg-emerald-500',
        },
      });
      onAdded(res.data);
    } catch (err) {
      console.error('Failed to add supplier:', err);
      Swal.fire({
        icon: 'error',
        title: 'Oops...',
        text: err.response?.data?.message || 'Failed to add supplier. Check constraints.',
        confirmButtonColor: '#4f46e5',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000000] bg-slate-900/70 backdrop-blur-md flex items-center justify-center p-3 sm:p-4 transition-all duration-300">
      <div className="bg-white dark:bg-slate-900 rounded-2xl p-5 sm:p-7 w-full max-w-4xl shadow-2xl border border-slate-200/60 dark:border-slate-800 max-h-[92vh] overflow-y-auto transform animate-in zoom-in-95 duration-200">
        <div className="flex justify-between items-center mb-5">
          <div>
            <h2 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
              Quick Add Supplier
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Same unified supplier form used across Purchase Orders, Quotations &amp; Expenses
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            className="rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </Button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5" noValidate>
          <SupplierFormFields
            form={form}
            setForm={setForm}
            errors={errors}
            onClearError={handleClearError}
            isVerifyingGstin={isVerifyingGstin}
            onVerifyGstin={handleVerifyGSTIN}
            variant="modal"
          />

          <div className="flex justify-end gap-3 pt-5 border-t border-slate-100 dark:border-slate-800">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="rounded-xl px-6 h-10 text-slate-600 hover:text-slate-900 hover:bg-slate-100 border-slate-200 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white transition-colors cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="rounded-xl px-6 h-10 bg-indigo-600 hover:bg-indigo-700 text-white shadow-md shadow-indigo-600/20 font-semibold cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Adding...
                </>
              ) : (
                'Add Supplier'
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
