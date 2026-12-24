import { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm, useWatch } from 'react-hook-form';
import Swal from 'sweetalert2';
import { fuzzyMatch, fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import {
  Plus,
  Search,
  Edit2,
  Trash2,
  Tag,
  CreditCard,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Layers,
  Save,
  X,
  Loader2,
  Receipt,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Sparkles,
  AlertCircle,
  Building2,
  Percent,
  Hash,
  ShieldCheck,
  FileSpreadsheet
} from 'lucide-react';
import { api } from '@/lib/axios';
import { Card, CardContent } from '@/components/ui/card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Pagination } from '@/components/ui/Pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import SearchableSelect from '@/components/ui/SearchableSelect';

export default function ExpenseMasterListPage() {
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize] = useState(10);
  const [sortField, setSortField] = useState('name');
  const [sortOrder, setSortOrder] = useState('asc');

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);

  // React Hook Form for Add/Edit Modal
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    control,
    formState: { errors }
  } = useForm({
    defaultValues: {
      code: '',
      name: '',
      description: '',
      status: 'ACTIVE',
      expenseWithSupplier: false,
      defaultGstRate: '0',
      hsnSacCode: '',
      expenseType: 'INDIRECT'
    }
  });

  // Fetch Expense Categories
  const {
    data: categories = [],
    isLoading,
    isRefetching,
    refetch
  } = useQuery({
    queryKey: ['expense-categories'],
    queryFn: async () => {
      const res = await api.get('/item-setup/expense-category');
      return Array.isArray(res.data) ? res.data : [];
    }
  });

  const currentStatus = useWatch({ control, name: 'status', defaultValue: 'ACTIVE' });
  const currentName = useWatch({ control, name: 'name', defaultValue: '' });
  const currentWithSupplier = useWatch({ control, name: 'expenseWithSupplier', defaultValue: false });
  const currentExpenseType = useWatch({ control, name: 'expenseType', defaultValue: 'INDIRECT' });
  const currentDefaultGstRate = useWatch({ control, name: 'defaultGstRate', defaultValue: '0' });
  const [debouncedName, setDebouncedName] = useState('');
  const [nameMatches, setNameMatches] = useState([]);
  const [isNameFocused, setIsNameFocused] = useState(false);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedName(currentName || '');
    }, 300);
    return () => clearTimeout(handler);
  }, [currentName]);

  useEffect(() => {
    if (debouncedName && debouncedName.trim().length >= 1) {
      const editId = editingCategory?.id;
      const matches = fuzzyFilterAndSort(categories || [], debouncedName, (c) => [c.name])
        .filter(c => c.id !== editId);
      setNameMatches(matches);
    } else {
      setNameMatches([]);
    }
  }, [debouncedName, categories, editingCategory]);

  // Open Add Modal
  const handleOpenAddModal = () => {
    setEditingCategory(null);
    reset({
      code: `EXP-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
      name: '',
      description: '',
      status: 'ACTIVE',
      expenseWithSupplier: false,
      defaultGstRate: '18',
      hsnSacCode: '',
      expenseType: 'INDIRECT'
    });
    setIsModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEditModal = (cat) => {
    setEditingCategory(cat);
    reset({
      code: cat.code || '',
      name: cat.name || '',
      description: cat.description || '',
      status: cat.status || 'ACTIVE',
      expenseWithSupplier: Boolean(cat.expenseWithSupplier),
      defaultGstRate: cat.defaultGstRate != null ? String(cat.defaultGstRate) : '0',
      hsnSacCode: cat.hsnSacCode || '',
      expenseType: cat.expenseType || 'INDIRECT'
    });
    setIsModalOpen(true);
  };

  // Save / Update Mutation
  const saveMutation = useMutation({
    mutationFn: async (formData) => {
      const payload = {
        code: formData.code ? formData.code.trim().toUpperCase() : undefined,
        name: formData.name ? formData.name.trim() : '',
        description: formData.description ? formData.description.trim() : null,
        status: formData.status || 'ACTIVE',
        expenseWithSupplier: Boolean(formData.expenseWithSupplier),
        defaultGstRate: formData.defaultGstRate !== '' ? parseFloat(formData.defaultGstRate) : 0,
        hsnSacCode: formData.hsnSacCode ? formData.hsnSacCode.trim().toUpperCase() : null,
        expenseType: formData.expenseType || 'INDIRECT'
      };

      if (editingCategory) {
        return (await api.put(`/item-setup/expense-category/${editingCategory.id}`, payload)).data;
      } else {
        return (await api.post('/item-setup/expense-category', payload)).data;
      }
    },
    onSuccess: (data) => {
      queryClient.invalidateQueries({ queryKey: ['expense-categories'] });
      setIsModalOpen(false);
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: `<span class="font-bold text-sm text-slate-800 dark:text-slate-100">${editingCategory ? 'Category Updated' : 'Category Created'}</span>`,
        html: `<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Expense Master category "${data.name || ''}" saved successfully.</p>`,
        icon: 'success',
        iconColor: '#10b981',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 3000,
        timerProgressBar: true,
        background: isDark ? '#0f172a' : '#ffffff',
        color: isDark ? '#f8fafc' : '#0f172a',
        customClass: {
          popup: 'rounded-xl border border-emerald-200 dark:border-emerald-900 shadow-lg p-3'
        }
      });
    },
    onError: (err) => {
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: '<span class="text-sm font-bold text-rose-600">Failed to Save Category</span>',
        text: err.response?.data?.message || err.message || 'An error occurred while saving the expense category.',
        icon: 'error',
        background: isDark ? '#0f172a' : '#ffffff',
        color: isDark ? '#f8fafc' : '#0f172a',
        confirmButtonColor: '#6366f1'
      });
    }
  });

  // Delete Mutation with acquired expense detection
  const deleteMutation = useMutation({
    mutationFn: async (id) => {
      return (await api.delete(`/item-setup/expense-category/${id}`)).data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['expense-categories'] });
      const isDark = document.documentElement.classList.contains('dark');
      Swal.fire({
        title: '<span class="font-bold text-sm text-slate-800 dark:text-slate-100">Category Deleted</span>',
        html: '<p class="text-xs text-slate-500 dark:text-slate-400 mt-1">Expense Master category deleted successfully.</p>',
        icon: 'success',
        iconColor: '#10b981',
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 3000,
        timerProgressBar: true,
        background: isDark ? '#0f172a' : '#ffffff',
        color: isDark ? '#f8fafc' : '#0f172a'
      });
    },
    onError: (err) => {
      const isDark = document.documentElement.classList.contains('dark');
      const data = err.response?.data;
      const expenses = data?.expenses || [];
      const errorMsg = data?.message || err.message || 'Cannot delete this expense master category.';

      Swal.fire({
        title: '<span class="text-base font-bold text-rose-600 dark:text-rose-400">Cannot Delete Expense Category</span>',
        html: `
          <div class="text-left text-xs space-y-3 mt-2">
            <div class="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-medium leading-relaxed">
              ${errorMsg}
            </div>
            ${
              expenses.length > 0
                ? `
              <div class="text-[11px] font-bold text-slate-500 uppercase tracking-wider">
                Acquired By Expense Records (${data?.count || expenses.length}):
              </div>
              <div class="max-h-48 overflow-y-auto space-y-1.5 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 bg-slate-50 dark:bg-slate-900">
                ${expenses
                  .map(
                    (exp) => `
                  <div class="flex items-center justify-between text-xs py-1.5 px-2 rounded-md bg-white dark:bg-slate-800/80 border border-slate-100 dark:border-slate-700/60">
                    <span class="font-semibold text-slate-800 dark:text-slate-200 truncate mr-2">${exp.title}</span>
                    <span class="font-mono font-bold text-indigo-600 dark:text-indigo-400 whitespace-nowrap">₹${Number(exp.amount || 0).toLocaleString('en-IN')}</span>
                  </div>
                `
                  )
                  .join('')}
              </div>
              <p class="text-[11px] text-slate-400 dark:text-slate-500 italic">
                To delete this category, please first reassign or delete the associated expense records.
              </p>
            `
                : ''
            }
          </div>
        `,
        icon: 'error',
        confirmButtonColor: '#4f46e5',
        confirmButtonText: 'Understood',
        background: isDark ? '#0f172a' : '#ffffff',
        color: isDark ? '#f8fafc' : '#0f172a',
        customClass: {
          popup: 'rounded-2xl border border-rose-200 dark:border-rose-900 shadow-2xl p-5'
        }
      });
    }
  });

  const handleDelete = (cat) => {
    const isDark = document.documentElement.classList.contains('dark');
    const linkedCount = cat._count?.expenses || (cat.expenses ? cat.expenses.length : 0);

    Swal.fire({
      title: `<span class="text-sm font-bold text-slate-900 dark:text-white">Delete Expense Category?</span>`,
      html: `
        <div class="text-xs text-slate-600 dark:text-slate-400 mt-2 text-left">
          Are you sure you want to permanently delete category <strong class="text-indigo-600 dark:text-indigo-400">${cat.name}</strong> (${cat.code || 'NO CODE'})?
          ${
            linkedCount > 0
              ? `<div class="mt-2 p-2 rounded bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 font-semibold border border-amber-200 dark:border-amber-800">
                  ⚠️ Note: System indicates ${linkedCount} expense(s) linked to this category. Deletion will be rejected if expenses are acquired.
                </div>`
              : ''
          }
        </div>
      `,
      icon: 'warning',
      iconColor: '#f59e0b',
      showCancelButton: true,
      confirmButtonColor: '#ef4444',
      cancelButtonColor: '#94a3b8',
      confirmButtonText: 'Yes, Delete',
      cancelButtonText: 'Cancel',
      background: isDark ? '#0f172a' : '#ffffff',
      color: isDark ? '#f8fafc' : '#0f172a',
      customClass: {
        popup: 'rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl p-5'
      }
    }).then((result) => {
      if (result.isConfirmed) {
        deleteMutation.mutate(cat.id);
      }
    });
  };

  // Filter & Sort Logic
  const filteredCategories = useMemo(() => {
    let list = [...categories];

    if (statusFilter === 'ACTIVE') {
      list = list.filter((c) => (c.status || 'ACTIVE') === 'ACTIVE');
    } else if (statusFilter === 'INACTIVE') {
      list = list.filter((c) => (c.status || 'ACTIVE') === 'INACTIVE');
    } else if (statusFilter === 'WITH_SUPPLIER') {
      list = list.filter((c) => Boolean(c.expenseWithSupplier));
    }

    if (searchTerm.trim()) {
      list = list.filter((c) =>
        fuzzyMatch([
          c.name,
          c.code,
          c.hsnSacCode,
          c.description,
          c.expenseType,
        ], searchTerm)
      );
    }

    list.sort((a, b) => {
      let valA = a[sortField] || '';
      let valB = b[sortField] || '';
      if (typeof valA === 'string') valA = valA.toLowerCase();
      if (typeof valB === 'string') valB = valB.toLowerCase();

      if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
      if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
      return 0;
    });

    return list;
  }, [categories, statusFilter, searchTerm, sortField, sortOrder]);

  // Pagination Slice
  const totalPages = Math.ceil(filteredCategories.length / pageSize) || 1;
  const paginatedCategories = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredCategories.slice(start, start + pageSize);
  }, [filteredCategories, currentPage, pageSize]);

  // KPI Calculations
  const stats = useMemo(() => {
    const total = categories.length;
    const active = categories.filter((c) => (c.status || 'ACTIVE') === 'ACTIVE').length;
    const inactive = total - active;
    const withSupplier = categories.filter((c) => Boolean(c.expenseWithSupplier)).length;
    const totalExpenses = categories.reduce(
      (sum, c) => sum + (c._count?.expenses || (c.expenses ? c.expenses.length : 0)),
      0
    );
    return { total, active, inactive, withSupplier, totalExpenses };
  }, [categories]);

  const handleSort = (field) => {
    if (sortField === field) {
      setSortOrder(sortOrder === 'asc' ? 'desc' : 'asc');
    } else {
      setSortField(field);
      setSortOrder('asc');
    }
  };

  return (
    <div className="p-2.5 sm:p-6 space-y-4 sm:space-y-6 max-w-7xl mx-auto overflow-x-hidden">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pb-2 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
            <span>Item Setup</span>
            <span>/</span>
            <span>Expense Master</span>
          </div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white flex flex-wrap items-center gap-2 sm:gap-2.5 mt-1">
            <span className="p-1.5 sm:p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900 shrink-0">
              <CreditCard className="w-5 h-5 sm:w-6 sm:h-6" />
            </span>
            <span>Expense Master</span>
            <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {categories.length} Categories
            </span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Manage comprehensive expense master categories with supplier requirement tags, HSN/SAC codes, and GST rates for automated finance entry.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto shrink-0">
          <Button
            variant="outline"
            size="sm"
            onClick={() => refetch()}
            disabled={isRefetching}
            className="flex-1 sm:flex-none h-9 px-3 rounded-xl border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <RotateCcw className={`w-3.5 h-3.5 mr-1.5 ${isRefetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>

          <Button
            size="sm"
            onClick={handleOpenAddModal}
            className="flex-1 sm:flex-none h-9 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-500/20"
          >
            <Plus className="w-4 h-4 mr-1.5" />
            Add Expense Master
          </Button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3.5">
        <Card className="min-w-0 rounded-2xl border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/90 shadow-xs">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-wider truncate">Total Masters</p>
              <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white mt-0.5 truncate">{stats.total}</h3>
              <p className="text-[10px] text-slate-400 mt-0.5 truncate">Defined Categories</p>
            </div>
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-100 dark:border-indigo-900 shrink-0">
              <Layers className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0 rounded-2xl border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/90 shadow-xs">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-wider truncate">With Supplier</p>
              <h3 className="text-xl sm:text-2xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5 truncate">{stats.withSupplier}</h3>
              <p className="text-[10px] text-emerald-600/80 dark:text-emerald-400/80 mt-0.5 truncate">Supplier Tagged</p>
            </div>
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-100 dark:border-emerald-900 shrink-0">
              <Building2 className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0 rounded-2xl border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/90 shadow-xs">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-wider truncate">Active Status</p>
              <h3 className="text-xl sm:text-2xl font-black text-blue-600 dark:text-blue-400 mt-0.5 truncate">{stats.active}</h3>
              <p className="text-[10px] text-blue-600/80 dark:text-blue-400/80 mt-0.5 truncate">In Dropdown</p>
            </div>
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center border border-blue-100 dark:border-blue-900 shrink-0">
              <CheckCircle2 className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="min-w-0 rounded-2xl border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900/90 shadow-xs">
          <CardContent className="p-3 sm:p-4 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-[10px] sm:text-[11px] font-bold text-slate-400 uppercase tracking-wider truncate">Acquired Entries</p>
              <h3 className="text-xl sm:text-2xl font-black text-purple-600 dark:text-purple-400 mt-0.5 truncate">{stats.totalExpenses}</h3>
              <p className="text-[10px] text-purple-600/80 dark:text-purple-400/80 mt-0.5 truncate">Linked Expenses</p>
            </div>
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-600 dark:text-purple-400 flex items-center justify-center border border-purple-100 dark:border-purple-900 shrink-0">
              <Receipt className="w-4 h-4 sm:w-5 sm:h-5" />
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-xs">
        <div className="relative flex-1 lg:max-w-md min-w-0">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <Input
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            placeholder="Search code, category name, HSN/SAC, or description..."
            className="pl-9 h-9 text-xs rounded-xl border-slate-200 dark:border-slate-700"
          />
          {searchTerm && (
            <button
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Status Tabs */}
          <div className="grid grid-cols-2 sm:flex rounded-xl p-1 bg-slate-100 dark:bg-slate-800 text-xs w-full sm:w-auto gap-1 sm:gap-0">
            {[
              { id: 'ALL', label: 'ALL' },
              { id: 'WITH_SUPPLIER', label: 'WITH SUPPLIER' },
              { id: 'ACTIVE', label: 'ACTIVE' },
              { id: 'INACTIVE', label: 'INACTIVE' }
            ].map((st) => (
              <button
                key={st.id}
                onClick={() => {
                  setStatusFilter(st.id);
                  setCurrentPage(1);
                }}
                className={`px-2.5 sm:px-3 py-1 rounded-lg font-bold text-[10.5px] sm:text-[11px] whitespace-nowrap transition-all ${
                  statusFilter === st.id
                    ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-xs'
                    : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          {(searchTerm || statusFilter !== 'ALL') && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setSearchTerm('');
                setStatusFilter('ALL');
                setCurrentPage(1);
              }}
              className="h-8 px-2 text-xs text-slate-500 hover:text-slate-800"
            >
              Reset
            </Button>
          )}
        </div>
      </div>

      {/* Main Table with Detailed Expense Master Columns & Mobile/Tablet Cards */}
      <Card className="rounded-2xl border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-xs overflow-hidden">
        {/* Mobile & Tablet Cards (< 1024px) */}
        <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800/60">
          {isLoading ? (
            Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="p-3">
                <div className="h-14 bg-slate-100 dark:bg-slate-800 rounded-xl animate-pulse" />
              </div>
            ))
          ) : paginatedCategories.length === 0 ? (
            <div className="py-12 px-4 text-center text-slate-400">
              <Receipt className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-700 mb-2" />
              <p className="font-semibold text-sm">No expense categories found</p>
              <p className="text-xs mt-0.5">Try adjusting your search or add a new master category.</p>
            </div>
          ) : (
            paginatedCategories.map((cat, idx) => {
              const globalIdx = (currentPage - 1) * pageSize + idx + 1;
              const expenseCount = cat._count?.expenses || (cat.expenses ? cat.expenses.length : 0);
              const isAcquired = expenseCount > 0;
              const isWithSupplier = Boolean(cat.expenseWithSupplier);

              return (
                <div key={cat.id} className="p-3 space-y-2.5 text-xs">
                  {/* Top Row: # + Code + Status + Actions */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-[11px] font-semibold text-slate-400">#{globalIdx}</span>
                        <span className="font-mono font-bold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[10.5px]">
                          {cat.code || '—'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[10px] uppercase tracking-wider ${
                            cat.status === 'ACTIVE'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {cat.status === 'ACTIVE' ? (
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <XCircle className="w-3 h-3 text-slate-400" />
                          )}
                          {cat.status || 'ACTIVE'}
                        </span>
                      </div>
                      <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-1.5 break-words">
                        <Tag className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                        <span>{cat.name}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleOpenEditModal(cat)}
                        title="Edit Category"
                        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/50"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </Button>

                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => handleDelete(cat)}
                        title={isAcquired ? `Acquired by ${expenseCount} expenses (protected)` : 'Delete Category'}
                        className="w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </div>

                  {/* Metadata Badges */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                      {cat.expenseType || 'INDIRECT'}
                    </span>

                    {isWithSupplier ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                        <Building2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                        With Supplier
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium text-slate-400 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                        Standard
                      </span>
                    )}

                    <span className="font-mono font-bold text-[10.5px] px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900">
                      GST {cat.defaultGstRate != null ? `${cat.defaultGstRate}%` : '0%'}
                    </span>

                    {cat.hsnSacCode && (
                      <span className="font-mono text-[10.5px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                        HSN/SAC: {cat.hsnSacCode}
                      </span>
                    )}

                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono font-bold text-[10.5px] ${
                        isAcquired
                          ? 'bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <Receipt className="w-3 h-3" />
                      {expenseCount} {expenseCount === 1 ? 'entry' : 'entries'}
                    </span>
                  </div>

                  {/* Description */}
                  {cat.description && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 break-words leading-relaxed">
                      {cat.description}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table (>= 1024px) */}
        <div className="hidden lg:block overflow-x-auto">
          <Table>
            <TableHeader className="bg-slate-50 dark:bg-slate-950 text-[11px] font-bold text-slate-500 uppercase tracking-wider">
              <TableRow className="border-b border-slate-200 dark:border-slate-800">
                <TableHead className="w-12 text-center">#</TableHead>
                <TableHead
                  className="cursor-pointer hover:text-indigo-600 transition-colors w-28"
                  onClick={() => handleSort('code')}
                >
                  <div className="flex items-center gap-1">
                    <span>Code</span>
                    {sortField === 'code' ? (
                      sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-300" />
                    )}
                  </div>
                </TableHead>

                <TableHead
                  className="cursor-pointer hover:text-indigo-600 transition-colors min-w-[180px]"
                  onClick={() => handleSort('name')}
                >
                  <div className="flex items-center gap-1">
                    <span>Category Name</span>
                    {sortField === 'name' ? (
                      sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-300" />
                    )}
                  </div>
                </TableHead>

                <TableHead className="w-28 text-center">Nature / Type</TableHead>

                <TableHead className="w-36 text-center">Supplier Tagging</TableHead>

                <TableHead className="w-24 text-center">HSN / SAC</TableHead>

                <TableHead className="w-24 text-center">Default GST</TableHead>

                <TableHead className="min-w-[180px]">Description</TableHead>

                <TableHead className="w-28 text-center">Linked Entries</TableHead>

                <TableHead
                  className="cursor-pointer hover:text-indigo-600 transition-colors w-24 text-center"
                  onClick={() => handleSort('status')}
                >
                  <div className="flex items-center justify-center gap-1">
                    <span>Status</span>
                    {sortField === 'status' ? (
                      sortOrder === 'asc' ? <ArrowUp className="w-3 h-3 text-indigo-600" /> : <ArrowDown className="w-3 h-3 text-indigo-600" />
                    ) : (
                      <ArrowUpDown className="w-3 h-3 text-slate-300" />
                    )}
                  </div>
                </TableHead>

                <TableHead className="w-20 text-right pr-4">Actions</TableHead>
              </TableRow>
            </TableHeader>

            <TableBody className="text-xs divide-y divide-slate-100 dark:divide-slate-800/60">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={11} className="py-4 text-center">
                      <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded-md animate-pulse"></div>
                    </TableCell>
                  </TableRow>
                ))
              ) : paginatedCategories.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={11} className="py-12 text-center text-slate-400">
                    <Receipt className="w-10 h-10 mx-auto text-slate-300 dark:text-slate-700 mb-2" />
                    <p className="font-semibold text-sm">No expense categories found</p>
                    <p className="text-xs mt-0.5">Try adjusting your search or add a new master category.</p>
                  </TableCell>
                </TableRow>
              ) : (
                paginatedCategories.map((cat, idx) => {
                  const globalIdx = (currentPage - 1) * pageSize + idx + 1;
                  const expenseCount = cat._count?.expenses || (cat.expenses ? cat.expenses.length : 0);
                  const isAcquired = expenseCount > 0;
                  const isWithSupplier = Boolean(cat.expenseWithSupplier);

                  return (
                    <TableRow
                      key={cat.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <TableCell className="text-center font-mono text-slate-400 font-semibold">
                        {globalIdx}
                      </TableCell>

                      <TableCell>
                        <span className="font-mono font-bold px-2 py-0.5 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px]">
                          {cat.code || '—'}
                        </span>
                      </TableCell>

                      <TableCell>
                        <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Tag className="w-3.5 h-3.5 text-indigo-500" />
                          <span>{cat.name}</span>
                        </div>
                      </TableCell>

                      {/* Nature / Type */}
                      <TableCell className="text-center">
                        <span className="inline-block px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wider bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700">
                          {cat.expenseType || 'INDIRECT'}
                        </span>
                      </TableCell>

                      {/* Supplier Tagging */}
                      <TableCell className="text-center">
                        {isWithSupplier ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                            <Building2 className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                            With Supplier
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium text-slate-400 bg-slate-50 dark:bg-slate-850 border border-slate-200 dark:border-slate-800">
                            Standard
                          </span>
                        )}
                      </TableCell>

                      {/* HSN / SAC */}
                      <TableCell className="text-center font-mono text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        {cat.hsnSacCode ? (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                            {cat.hsnSacCode}
                          </span>
                        ) : (
                          <span className="text-slate-400 italic">—</span>
                        )}
                      </TableCell>

                      {/* Default GST */}
                      <TableCell className="text-center">
                        <span className="font-mono font-bold text-[11px] px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900">
                          {cat.defaultGstRate != null ? `${cat.defaultGstRate}%` : '0%'}
                        </span>
                      </TableCell>

                      <TableCell className="text-slate-500 dark:text-slate-400 max-w-xs truncate">
                        {cat.description || <span className="text-slate-300 dark:text-slate-600 italic">No description</span>}
                      </TableCell>

                      <TableCell className="text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-mono font-bold text-[11px] ${
                            isAcquired
                              ? 'bg-purple-50 dark:bg-purple-950/50 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          <Receipt className="w-3 h-3" />
                          {expenseCount} {expenseCount === 1 ? 'entry' : 'entries'}
                        </span>
                      </TableCell>

                      <TableCell className="text-center">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold text-[10px] uppercase tracking-wider ${
                            cat.status === 'ACTIVE'
                              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {cat.status === 'ACTIVE' ? (
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <XCircle className="w-3 h-3 text-slate-400" />
                          )}
                          {cat.status || 'ACTIVE'}
                        </span>
                      </TableCell>

                      <TableCell className="text-right pr-4">
                        <div className="flex items-center justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleOpenEditModal(cat)}
                            title="Edit Category"
                            className="w-7 h-7 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/50"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </Button>

                          <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => handleDelete(cat)}
                            title={isAcquired ? `Acquired by ${expenseCount} expenses (protected)` : 'Delete Category'}
                            className={`w-7 h-7 rounded-lg transition-colors ${
                              isAcquired
                                ? 'text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                                : 'text-slate-500 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                            }`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination */}
        {filteredCategories.length > 0 && (
          <div className="p-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="text-xs text-slate-500">
              Showing{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {(currentPage - 1) * pageSize + 1}
              </strong>{' '}
              to{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {Math.min(currentPage * pageSize, filteredCategories.length)}
              </strong>{' '}
              of <strong className="text-slate-800 dark:text-slate-200">{filteredCategories.length}</strong> categories
            </div>

            <Pagination
              currentPage={currentPage}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
            />
          </div>
        )}
      </Card>

      {/* Add / Edit Expense Category Modal with Detailed Fields */}
      {isModalOpen && (
        <div 
          className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-6 backdrop-blur-[2px] bg-slate-900/[0.1] dark:bg-slate-950/40 pointer-events-auto animate-in fade-in duration-200"
          onClick={() => setIsModalOpen(false)}
        >
          <div 
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl shadow-[0_25px_70px_-15px_rgba(15,23,42,0.25)] border border-slate-200 dark:border-slate-800 overflow-hidden flex flex-col animate-in zoom-in-95 duration-200 max-h-[92vh]"
          >
            {/* Top Accent Gradient Bar */}
            <div className="h-1.5 w-full bg-gradient-to-r from-indigo-500 via-purple-500 to-indigo-600" />

            {/* Modal Header */}
            <div className="px-4 pt-4 pb-3 sm:px-6 sm:pt-5 sm:pb-4 border-b border-slate-100 dark:border-slate-800/80 flex items-start sm:items-center justify-between gap-2 bg-slate-50/40 dark:bg-slate-950/40">
              <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
                <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-gradient-to-br from-indigo-500 via-indigo-600 to-purple-600 text-white shadow-md shadow-indigo-500/25 flex items-center justify-center shrink-0">
                  <CreditCard className="w-4.5 h-4.5 sm:w-5 sm:h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white tracking-tight flex items-center gap-2 flex-wrap">
                    <span>{editingCategory ? 'Edit Expense Master' : 'Add Expense Master'}</span>
                    <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-600 dark:text-indigo-400 border border-indigo-100 dark:border-indigo-900">
                      Master
                    </span>
                  </h3>
                  <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Configure master category rules, supplier association, default GST, and HSN/SAC code
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="w-8 h-8 rounded-xl bg-slate-100/80 hover:bg-slate-200/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 transition-all flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Form */}
            <form onSubmit={handleSubmit((data) => saveMutation.mutate(data))} className="flex flex-col flex-1 overflow-y-auto">
              <div className="p-4 sm:p-6 space-y-4">
                {/* Category Code */}
                <div>
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <Tag className="w-3.5 h-3.5 text-indigo-500" />
                      Category Code *
                    </span>
                    <button
                      type="button"
                      onClick={() => setValue('code', `EXP-${Math.random().toString(36).substring(2, 6).toUpperCase()}`)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors"
                    >
                      <Sparkles className="w-3 h-3" /> Auto Generate
                    </button>
                  </Label>
                  <Input
                    {...register('code', { required: 'Code is required' })}
                    placeholder="e.g. EXP-OFF, EXP-UTL"
                    className="h-10 px-3.5 text-xs font-mono uppercase font-bold tracking-wider rounded-xl border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/50 focus:bg-white dark:focus:bg-slate-900 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                  />
                  {errors.code && <p className="text-rose-500 text-[11px] font-medium mt-1">{errors.code.message}</p>}
                </div>

                {/* Category Name */}
                <div className="relative">
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <CreditCard className="w-3.5 h-3.5 text-indigo-500" />
                      Category Name *
                    </span>
                    <span className="text-[10px] text-indigo-500 dark:text-indigo-400 font-normal">Shows in expense dropdown</span>
                  </Label>
                  <Input
                    {...register('name', { required: 'Category name is required' })}
                    onFocus={() => setIsNameFocused(true)}
                    onBlur={(e) => {
                      register('name').onBlur?.(e);
                      setTimeout(() => setIsNameFocused(false), 200);
                    }}
                    placeholder="e.g. Office Supplies, Vendor Maintenance, Freight Inward..."
                    className="h-10 px-3.5 text-xs font-semibold rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 transition-all"
                  />
                  {errors.name && <p className="text-rose-500 text-[11px] font-medium mt-1">{errors.name.message}</p>}

                  {/* Similar Duplicate Warn overlay */}
                  {isNameFocused && nameMatches.length > 0 && (
                    <div className="absolute z-20 w-full mt-1 bg-amber-50 dark:bg-amber-950/90 border border-amber-200 dark:border-amber-800 rounded-lg p-2.5 shadow-md flex items-start justify-between gap-2">
                      <div className="flex items-start gap-2 flex-1">
                        <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-[11px] font-bold text-amber-800 dark:text-amber-300">Similar categories exist:</p>
                          <ul className="list-disc pl-3.5 mt-0.5 space-y-0.5 text-[10px] text-amber-700 dark:text-amber-400 font-medium">
                            {nameMatches.slice(0, 3).map(m => (
                              <li key={m.id}>{m.name} ({m.code})</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setIsNameFocused(false);
                        }}
                        className="text-amber-600 hover:text-amber-800 dark:hover:text-amber-200 p-0.5 rounded cursor-pointer"
                        title="Dismiss"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </div>

                {/* 🌟 EXPENSE WITH SUPPLIER CHECKBOX CARD (Explicit User Request) */}
                <div className={`p-3.5 rounded-2xl border transition-all ${
                  currentWithSupplier
                    ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50/60 dark:bg-emerald-950/30 ring-1 ring-emerald-500/20'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50'
                }`}>
                  <label className="flex items-start gap-3 cursor-pointer">
                    <input
                      type="checkbox"
                      {...register('expenseWithSupplier')}
                      className="mt-0.5 w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500 border-slate-300 dark:border-slate-600 cursor-pointer"
                    />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                          <Building2 className={`w-4 h-4 ${currentWithSupplier ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-400'}`} />
                          Expense with Supplier
                        </span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          currentWithSupplier
                            ? 'bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-200'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-500'
                        }`}>
                          {currentWithSupplier ? 'ENABLED' : 'OPTIONAL'}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                        When enabled, entries under this category on the <strong className="text-indigo-600 dark:text-indigo-400">/finance/expenses</strong> page will automatically display the <strong>Supplier search dropdown</strong>, invoice number, and full <strong>GST tax breakdown (CGST/SGST/IGST)</strong> just like on Purchase Orders.
                      </p>
                    </div>
                  </label>
                </div>

                {/* 3-Column Detailed Master Settings: Nature, Default GST %, HSN/SAC */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {/* Expense Nature / Type */}
                  <div>
                    <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 block">
                      Expense Nature
                    </Label>
                    <SearchableSelect
                      {...register('expenseType')}
                      value={currentExpenseType || 'INDIRECT'}
                      onChange={(e) => setValue('expenseType', e.target.value, { shouldValidate: true, shouldDirty: true })}
                      className="w-full h-10 px-2.5 text-xs font-semibold rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    >
                      <option value="INDIRECT">INDIRECT (Admin / Sales)</option>
                      <option value="DIRECT">DIRECT (Production / COGS)</option>
                      <option value="OPERATIONAL">OPERATIONAL</option>
                      <option value="FINANCIAL">FINANCIAL</option>
                    </SearchableSelect>
                  </div>

                  {/* Default GST Rate */}
                  <div>
                    <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center justify-between">
                      <span className="flex items-center gap-1">
                        <Percent className="w-3.5 h-3.5 text-indigo-500" />
                        Default GST %
                      </span>
                    </Label>
                    <SearchableSelect
                      {...register('defaultGstRate')}
                      value={currentDefaultGstRate ?? '0'}
                      onChange={(e) => setValue('defaultGstRate', e.target.value, { shouldValidate: true, shouldDirty: true })}
                      className="w-full h-10 px-2.5 text-xs font-bold font-mono rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-indigo-600 dark:text-indigo-400"
                    >
                      <option value="0">0% (Exempt)</option>
                      <option value="5">5% GST</option>
                      <option value="12">12% GST</option>
                      <option value="18">18% GST (Standard)</option>
                      <option value="28">28% GST</option>
                    </SearchableSelect>
                  </div>

                  {/* HSN / SAC Code */}
                  <div>
                    <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 flex items-center gap-1">
                      <Hash className="w-3.5 h-3.5 text-indigo-500" />
                      HSN / SAC Code
                    </Label>
                    <Input
                      {...register('hsnSacCode')}
                      placeholder="e.g. 998311"
                      className="h-10 px-3 text-xs font-mono uppercase rounded-xl border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                  </div>
                </div>

                {/* Description / Purpose */}
                <div>
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 block">
                    Description / Purpose
                  </Label>
                  <textarea
                    {...register('description')}
                    rows={2}
                    placeholder="Optional brief description of what expenses fall under this category..."
                    className="w-full p-2.5 text-xs rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 text-slate-800 dark:text-slate-200 placeholder:text-slate-400 resize-none transition-all leading-relaxed"
                  />
                </div>

                {/* Status Segmented Cards */}
                <div>
                  <Label className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5 block">
                    Active Status
                  </Label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <label 
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                        currentStatus === 'ACTIVE'
                          ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 shadow-xs ring-1 ring-emerald-500/30'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <input
                        type="radio"
                        value="ACTIVE"
                        {...register('status')}
                        className="text-emerald-600 focus:ring-emerald-500"
                      />
                      <div className="flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <span className="text-xs font-bold">ACTIVE</span>
                      </div>
                    </label>

                    <label 
                      className={`flex items-center gap-2.5 p-2.5 rounded-xl border cursor-pointer transition-all ${
                        currentStatus === 'INACTIVE'
                          ? 'border-slate-400 bg-slate-100/90 dark:bg-slate-800 text-slate-800 dark:text-slate-200 shadow-xs ring-1 ring-slate-400/30'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800/50 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <input
                        type="radio"
                        value="INACTIVE"
                        {...register('status')}
                        className="text-slate-600 focus:ring-slate-500"
                      />
                      <div className="flex items-center gap-1.5">
                        <XCircle className="w-4 h-4 text-slate-400" />
                        <span className="text-xs font-bold">INACTIVE</span>
                      </div>
                    </label>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-1">
                    Only ACTIVE categories appear in the finance expense creation and editing dropdown.
                  </p>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="px-4 py-3 sm:px-6 sm:py-4 bg-slate-50/80 dark:bg-slate-950/70 border-t border-slate-100 dark:border-slate-800/80 rounded-b-2xl sm:rounded-b-3xl flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 sm:gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setIsModalOpen(false)}
                  className="w-full sm:w-auto h-10 px-4.5 rounded-xl border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 transition-all"
                >
                  Cancel
                </Button>

                <Button
                  type="submit"
                  size="sm"
                  disabled={saveMutation.isPending}
                  className="w-full sm:w-auto justify-center h-10 px-6 rounded-xl bg-gradient-to-r from-indigo-600 via-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-bold text-xs shadow-md shadow-indigo-500/25 active:scale-[0.98] transition-all flex items-center gap-2"
                >
                  {saveMutation.isPending ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    <>
                      <Save className="w-4 h-4" />
                      {editingCategory ? 'Update Category' : 'Create Category'}
                    </>
                  )}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}