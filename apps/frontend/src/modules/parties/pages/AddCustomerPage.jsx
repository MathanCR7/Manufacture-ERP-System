import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, UserPlus, Check } from 'lucide-react';
import { api } from '@/lib/axios';
import Swal from 'sweetalert2';
import { Skeleton } from '@/components/ui/skeleton';
import CustomerFormFields from '@/components/forms/CustomerFormFields';
import {
  createEmptyCustomerFormState,
  hydrateCustomerFormState,
  validateAndBuildCustomerPayload,
} from '@/utils/customerFormUtils';

function AddCustomerFormInner({ id, isEditMode, initialCustomer }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = useState(() =>
    isEditMode && initialCustomer
      ? hydrateCustomerFormState(initialCustomer)
      : createEmptyCustomerFormState()
  );
  const [errors, setErrors] = useState({});

  const handleClearError = (key) => {
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const mutation = useMutation({
    mutationFn: async (payload) => {
      if (isEditMode) {
        const response = await api.put(`/parties/customers/${id}`, payload);
        return response.data;
      }
      const response = await api.post('/parties/customers', payload);
      return response.data;
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      queryClient.invalidateQueries({ queryKey: ['customer', id] });
      queryClient.invalidateQueries({ queryKey: ['customers-list'] });
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-extrabold text-xs text-slate-800 dark:text-slate-100">${isEditMode ? 'Customer Updated!' : 'Customer Added!'}</span>`,
        html: `<p class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">${isEditMode ? `Customer "${data.name}" updated.` : `Customer "${data.name}" saved.`}</p>`,
        icon: 'success',
        iconColor: '#10b981',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 2500,
        timerProgressBar: true,
        background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
        color: isDark ? '#f8fafc' : '#0f172a',
        customClass: {
          popup: 'rounded-xl border border-emerald-100 dark:border-emerald-950 shadow-lg p-3',
          timerProgressBar: 'bg-emerald-500',
        },
      });
      navigate('/parties/customers');
    },
    onError: (err) => {
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-extrabold text-xs text-slate-800 dark:text-slate-100">Operation Failed</span>`,
        html: `<p class="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">${err.response?.data?.message || 'Failed to save customer details.'}</p>`,
        icon: 'error',
        iconColor: '#ef4444',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 3500,
        timerProgressBar: true,
        background: isDark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.95)',
        color: isDark ? '#f8fafc' : '#0f172a',
        customClass: {
          popup: 'rounded-xl border border-red-100 dark:border-red-950 shadow-lg p-3',
          timerProgressBar: 'bg-red-500',
        },
      });
    },
  });

  const handleSubmit = (e) => {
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
    mutation.mutate(check.payload);
  };

  return (
    <div className="w-full max-w-full overflow-x-clip px-1.5 sm:px-2.5 py-1.5 space-y-1.5 text-[11px]">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => navigate('/parties/customers')}
            aria-label="Back to customers"
            className="w-6 h-6 rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
          </button>
          <div className="w-6 h-6 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-100 dark:border-indigo-800 shrink-0">
            <UserPlus className="w-3.5 h-3.5" />
          </div>
          <h1 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate">
            {isEditMode ? 'Edit Customer' : 'Add Customer'}
          </h1>
        </div>
      </div>

      {/* Compact Form Container */}
      <form onSubmit={handleSubmit} noValidate className="space-y-2">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs p-2.5 sm:p-3 overflow-visible">
          <CustomerFormFields
            form={form}
            setForm={setForm}
            errors={errors}
            onClearError={handleClearError}
            variant="page"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            disabled={mutation.isPending}
            className="inline-flex items-center justify-center gap-1 h-7 px-4 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white rounded-lg font-bold text-[11px] cursor-pointer transition-colors"
          >
            <Check className="w-3.5 h-3.5" />
            <span>{mutation.isPending ? 'Saving...' : isEditMode ? 'Update' : 'Save Customer'}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/parties/customers')}
            className="inline-flex items-center justify-center h-7 px-3.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-lg font-bold text-[11px] cursor-pointer transition-colors"
          >
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}

export default function AddCustomerPage() {
  const { id } = useParams();
  const isEditMode = Boolean(id);

  const { data: existingCustomer, isLoading: isFetching } = useQuery({
    queryKey: ['customer', id],
    queryFn: async () => {
      const response = await api.get(`/parties/customers/${id}`);
      return response.data;
    },
    enabled: isEditMode,
  });

  if (isEditMode && isFetching) {
    return (
      <div className="p-2.5 space-y-2">
        <Skeleton className="h-7 w-44 rounded-lg" />
        <Skeleton className="h-[240px] w-full rounded-xl" />
      </div>
    );
  }

  return (
    <AddCustomerFormInner
      key={isEditMode ? existingCustomer?.id || id : 'new'}
      id={id}
      isEditMode={isEditMode}
      initialCustomer={existingCustomer}
    />
  );
}
