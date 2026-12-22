import { useState } from 'react';
import { X, Loader2, UserPlus, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/axios';
import Swal from 'sweetalert2';
import CustomerFormFields from '@/components/forms/CustomerFormFields';
import {
  createEmptyCustomerFormState,
  validateAndBuildCustomerPayload,
} from '@/utils/customerFormUtils';

export default function QuickAddCustomerModal({ onAdded, onClose }) {
  const [form, setForm] = useState(() => createEmptyCustomerFormState());
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleClearError = (key) => {
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const check = validateAndBuildCustomerPayload(form);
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
      const res = await api.post('/parties/customers', check.payload);
      const newCustomer = res.data;

      Swal.fire({
        icon: 'success',
        title: 'Customer Added!',
        text: `${newCustomer.name} has been saved successfully.`,
        timer: 1500,
        showConfirmButton: false,
        toast: true,
        position: 'top-end',
      });

      if (onAdded) onAdded(newCustomer);
      if (onClose) onClose();
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Failed to Add Customer',
        text: err?.response?.data?.message || err?.response?.data?.error || err.message,
        confirmButtonColor: '#4f46e5',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto animate__animated animate__fadeIn">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl w-full max-w-4xl shadow-2xl max-h-[92vh] overflow-y-auto flex flex-col my-4">
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50/50 dark:bg-slate-950/50 sticky top-0 z-10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 flex items-center justify-center text-indigo-600 dark:text-indigo-400">
              <UserPlus className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Quick Add Customer</h3>
              <p className="text-[11px] text-slate-500">
                Create client party for Sales Orders, Billing &amp; Production Orders
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            type="button"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-5 text-xs" noValidate>
          <CustomerFormFields
            form={form}
            setForm={setForm}
            errors={errors}
            onClearError={handleClearError}
            variant="modal"
            autoFocusName
          />

          {/* Action Buttons */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="text-xs font-bold rounded-xl h-9 px-4 cursor-pointer"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting}
              className="text-xs font-bold rounded-xl h-9 px-5 bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer shadow-sm flex items-center gap-1.5"
            >
              {isSubmitting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  Save &amp; Select
                </>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
