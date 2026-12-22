import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '@/lib/axios';
import Swal from 'sweetalert2';

import { Card, CardContent } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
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
        title: `<span class="font-extrabold text-sm text-slate-800 dark:text-slate-100">${isEditMode ? 'Customer Updated!' : 'Customer Added!'}</span>`,
        html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${isEditMode ? `Customer "${data.name}" has been updated.` : `Customer "${data.name}" has been registered successfully.`}</p>`,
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
      navigate('/parties/customers');
    },
    onError: (err) => {
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-extrabold text-sm text-slate-800 dark:text-slate-100">Operation Failed</span>`,
        html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">${err.response?.data?.message || 'Failed to save customer details.'}</p>`,
        icon: 'error',
        iconColor: '#ef4444',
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
          popup: 'rounded-2xl border border-red-100 dark:border-red-950 shadow-xl backdrop-blur-md p-4',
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
    <div className="w-full max-w-full px-4 sm:px-6 lg:px-8 py-5 space-y-4 mx-auto transition-all duration-300">
      <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
        {isEditMode ? 'Edit Customer' : 'Add Customer'}
      </h1>

      <form onSubmit={handleSubmit} noValidate>
        <Card className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xs overflow-visible text-xs">
          <CardContent className="p-5">
            <CustomerFormFields
              form={form}
              setForm={setForm}
              errors={errors}
              onClearError={handleClearError}
              variant="page"
            />
          </CardContent>
        </Card>

        <div className="mt-4 flex space-x-3">
          <Button
            type="submit"
            disabled={mutation.isPending}
            className="px-6 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl shadow-md font-bold text-xs cursor-pointer h-9"
          >
            {mutation.isPending ? 'Submitting...' : 'Submit'}
          </Button>
          <Button
            type="button"
            onClick={() => navigate('/parties/customers')}
            className="px-6 py-2 bg-rose-600 hover:bg-rose-700 dark:bg-rose-700 dark:hover:bg-rose-800 text-white rounded-xl shadow-md font-bold text-xs cursor-pointer h-9 transition-colors"
          >
            Cancel
          </Button>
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
      <div className="space-y-6">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-[400px] w-full" />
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
