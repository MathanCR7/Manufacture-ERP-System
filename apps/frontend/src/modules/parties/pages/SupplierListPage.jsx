import React, { useState, useEffect, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation } from 'react-router-dom';
import {
  Edit,
  Trash2,
  Plus,
  Search,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  RotateCcw,
  X,
  Building2,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { Skeleton } from '@/components/ui/skeleton';
import AddSupplierPage from './AddSupplierPage';
import { Pagination } from '@/components/ui/Pagination';
import Swal from 'sweetalert2';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import SearchableSelect from '@/components/ui/SearchableSelect';

export default function SupplierListPage() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const [view, setView] = useState({ type: 'list', prefill: null });

  useEffect(() => {
    if (
      location.pathname === '/parties/suppliers/add' ||
      location.pathname.startsWith('/parties/suppliers/edit/') ||
      location.state
    ) {
      setView({ type: 'create', prefill: location.state });
    } else {
      setView({ type: 'list', prefill: null });
    }
  }, [location]);

  // Search & Filter State
  const [searchTerm, setSearchTerm] = useState('');
  const [balanceTypeFilter, setBalanceTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('name_asc');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const { data: suppliers = [], isLoading } = useQuery({
    queryKey: ['suppliers'],
    queryFn: async () => {
      const response = await api.get('/parties/suppliers');
      return response.data || [];
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id) => {
      await api.delete(`/parties/suppliers/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['suppliers'] });
    },
  });

  const handleDelete = (id) => {
    Swal.fire({
      title: 'Delete Supplier?',
      text: 'This action cannot be undone.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#e11d48',
      cancelButtonColor: '#64748b',
      confirmButtonText: 'Yes, delete',
      cancelButtonText: 'Cancel',
      customClass: {
        popup: 'rounded-2xl shadow-xl',
        confirmButton: 'rounded-lg text-xs font-bold px-3.5 py-1.5',
        cancelButton: 'rounded-lg text-xs font-bold px-3.5 py-1.5',
      },
    }).then((result) => {
      if (result.isConfirmed) {
        deleteMutation.mutate(id);
      }
    });
  };

  // Filter and Sort Logic
  const sortedAndFiltered = useMemo(() => {
    const result = (suppliers || []).filter((s) => {
      const matchesSearch =
        !searchTerm.trim() ||
        fuzzyMatch([s.name, s.contactPerson, s.phone, s.email, s.gstin, s.pan, s.address], searchTerm);
      const matchesBalanceType = balanceTypeFilter === 'ALL' || s.balanceType === balanceTypeFilter;
      const matchesStatus = statusFilter === 'ALL' || (s.status || 'ACTIVE') === statusFilter;
      return matchesSearch && matchesBalanceType && matchesStatus;
    });

    result.sort((a, b) => {
      if (sortBy === 'name_asc') return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
      if (sortBy === 'name_desc') return (b.name || '').localeCompare(a.name || '', undefined, { sensitivity: 'base' });
      if (sortBy === 'contact_asc') return (a.contactPerson || '').localeCompare(b.contactPerson || '', undefined, { sensitivity: 'base' });
      if (sortBy === 'contact_desc') return (b.contactPerson || '').localeCompare(a.contactPerson || '', undefined, { sensitivity: 'base' });
      if (sortBy === 'phone_asc') return (a.phone || '').localeCompare(b.phone || '', undefined, { numeric: true });
      if (sortBy === 'phone_desc') return (b.phone || '').localeCompare(a.phone || '', undefined, { numeric: true });
      if (sortBy === 'latest') return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      if (sortBy === 'oldest') return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
      if (sortBy === 'credit_desc') return (parseFloat(b.creditLimit) || 0) - (parseFloat(a.creditLimit) || 0);
      if (sortBy === 'credit_asc') return (parseFloat(a.creditLimit) || 0) - (parseFloat(b.creditLimit) || 0);
      if (sortBy === 'balance_desc') return (parseFloat(b.openingBalance) || 0) - (parseFloat(a.openingBalance) || 0);
      if (sortBy === 'balance_asc') return (parseFloat(a.openingBalance) || 0) - (parseFloat(b.openingBalance) || 0);
      if (sortBy === 'balance_type') return (a.balanceType || '').localeCompare(b.balanceType || '');
      return 0;
    });

    return result;
  }, [suppliers, searchTerm, balanceTypeFilter, statusFilter, sortBy]);

  const totalPages = Math.ceil(sortedAndFiltered.length / itemsPerPage) || 1;
  const paginatedSuppliers = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return sortedAndFiltered.slice(startIndex, startIndex + itemsPerPage);
  }, [sortedAndFiltered, currentPage, itemsPerPage]);

  const handleToggleSortName = () => {
    setSortBy((prev) => (prev === 'name_asc' ? 'name_desc' : 'name_asc'));
    setCurrentPage(1);
  };
  const handleToggleSortContact = () => {
    setSortBy((prev) => (prev === 'contact_asc' ? 'contact_desc' : 'contact_asc'));
    setCurrentPage(1);
  };
  const handleToggleSortPhone = () => {
    setSortBy((prev) => (prev === 'phone_asc' ? 'phone_desc' : 'phone_asc'));
    setCurrentPage(1);
  };
  const handleToggleSortCredit = () => {
    setSortBy((prev) => (prev === 'credit_desc' ? 'credit_asc' : 'credit_desc'));
    setCurrentPage(1);
  };
  const handleToggleSortBalance = () => {
    setSortBy((prev) => (prev === 'balance_desc' ? 'balance_asc' : 'balance_desc'));
    setCurrentPage(1);
  };
  const handleToggleSortType = () => {
    setSortBy((prev) => (prev === 'balance_type' ? 'name_asc' : 'balance_type'));
    setCurrentPage(1);
  };

  const isFilterActive =
    searchTerm !== '' || balanceTypeFilter !== 'ALL' || statusFilter !== 'ALL' || sortBy !== 'name_asc';

  const handleResetFilters = () => {
    setSearchTerm('');
    setBalanceTypeFilter('ALL');
    setStatusFilter('ALL');
    setSortBy('name_asc');
    setCurrentPage(1);
  };

  if (isLoading) {
    return (
      <div className="p-2.5 space-y-2">
        <Skeleton className="h-8 w-52 rounded-lg" />
        <Skeleton className="h-[340px] w-full rounded-xl" />
      </div>
    );
  }

  if (view.type === 'create') {
    return <AddSupplierPage />;
  }

  return (
    <div className="w-full max-w-full overflow-x-clip px-1.5 sm:px-2.5 py-1.5 space-y-1.5 text-[11px]">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-100 dark:border-indigo-800 shrink-0">
            <Building2 className="w-3.5 h-3.5" />
          </div>
          <h1 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate">
            Suppliers
          </h1>
          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800 shrink-0">
            {suppliers.length}
          </span>
        </div>

        <Link
          to="/parties/suppliers/add"
          className="h-7 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-semibold transition-all cursor-pointer inline-flex items-center justify-center gap-1 shrink-0 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Supplier</span>
        </Link>
      </div>

      {/* Main Compact Container */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
        {/* Compact Toolbar */}
        <div className="px-2 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-1.5">
          <div className="relative w-full lg:w-64 min-w-0">
            <Search className="absolute left-2 top-1/2 -translate-y-1/2 h-3 w-3 text-slate-400 pointer-events-none" />
            <input
              type="text"
              placeholder="Search name, contact, phone, GSTIN..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full h-7 pl-7 pr-6 text-[11px] border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-500"
            />
            {searchTerm && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setCurrentPage(1);
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded-full cursor-pointer"
                title="Clear search"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 w-full lg:w-auto justify-start lg:justify-end">
            <div className="min-w-0">
              <SearchableSelect
                value={balanceTypeFilter}
                onChange={(e) => {
                  setBalanceTypeFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full sm:w-28 h-7 px-2 text-[10.5px] font-medium border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">Balance: All</option>
                <option value="CREDIT">Credit Only</option>
                <option value="DEBIT">Debit Only</option>
              </SearchableSelect>
            </div>

            <div className="min-w-0">
              <SearchableSelect
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full sm:w-24 h-7 px-2 text-[10.5px] font-medium border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">Status: All</option>
                <option value="ACTIVE">Active</option>
                <option value="INACTIVE">Inactive</option>
              </SearchableSelect>
            </div>

            <div className="col-span-2 sm:col-span-1 flex items-center gap-1.5 min-w-0">
              <div className="relative flex-1 sm:flex-none sm:w-44 min-w-0">
                <span className="absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none text-indigo-600 dark:text-indigo-400 z-10">
                  <ArrowUpDown className="w-3 h-3" />
                </span>
                <SearchableSelect
                  value={sortBy}
                  onChange={(e) => {
                    setSortBy(e.target.value);
                    setCurrentPage(1);
                  }}
                  className="w-full h-7 pl-6 pr-5 text-[10.5px] font-semibold border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
                  aria-label="Sort options"
                >
                  <option value="name_asc">Name (A → Z)</option>
                  <option value="name_desc">Name (Z → A)</option>
                  <option value="contact_asc">Contact (A → Z)</option>
                  <option value="contact_desc">Contact (Z → A)</option>
                  <option value="phone_asc">Phone (Asc)</option>
                  <option value="phone_desc">Phone (Desc)</option>
                  <option value="credit_desc">Credit (High → Low)</option>
                  <option value="credit_asc">Credit (Low → High)</option>
                  <option value="balance_desc">Balance (High → Low)</option>
                  <option value="balance_asc">Balance (Low → High)</option>
                  <option value="latest">Latest Added</option>
                  <option value="oldest">Oldest First</option>
                </SearchableSelect>
              </div>

              {isFilterActive && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="h-7 px-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center gap-1 text-[10px] font-semibold shrink-0 cursor-pointer"
                  title="Reset filters and sort"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span className="hidden sm:inline">Reset</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Mobile & Tablet Compact Card List (< lg) */}
        <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800/80">
          {paginatedSuppliers.length === 0 ? (
            <div className="text-center py-8 px-3 text-slate-400 dark:text-slate-500 text-[11px] font-medium">
              No suppliers found.
            </div>
          ) : (
            paginatedSuppliers.map((supplier, index) => {
              const computedIdx = (currentPage - 1) * itemsPerPage + index + 1;
              const isCredit = supplier.balanceType === 'CREDIT';
              return (
                <div
                  key={supplier.id}
                  className="p-2 sm:p-2.5 space-y-1.5 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[9.5px] font-bold text-slate-400">#{computedIdx}</span>
                        <span className="font-bold text-slate-900 dark:text-slate-100 text-[11.5px] break-words leading-tight">
                          {supplier.name}
                        </span>
                        <span
                          className={`inline-flex items-center px-1.5 py-0 rounded-full text-[8.5px] font-bold border uppercase tracking-wide ${
                            isCredit
                              ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-400 dark:border-rose-900/60'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-400 dark:border-emerald-900/60'
                          }`}
                        >
                          {supplier.balanceType || 'CREDIT'}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[10.5px] text-slate-600 dark:text-slate-300">
                        {supplier.contactPerson && <span className="font-medium">{supplier.contactPerson}</span>}
                        {supplier.phone && <span className="font-mono font-semibold">{supplier.phone}</span>}
                        {supplier.email && <span className="text-slate-500 dark:text-slate-400 break-all">{supplier.email}</span>}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Link
                        to={`/parties/suppliers/edit/${supplier.id}`}
                        title="Edit supplier"
                        className="inline-flex items-center justify-center text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 p-1 rounded-md border border-indigo-100 dark:border-indigo-900/60"
                      >
                        <Edit className="w-3 h-3" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleDelete(supplier.id)}
                        title="Delete supplier"
                        className="inline-flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 p-1 rounded-md cursor-pointer border border-rose-100 dark:border-rose-900/60"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 bg-slate-50/80 dark:bg-slate-800/40 rounded-lg px-2 py-1 border border-slate-100 dark:border-slate-800 text-[10px]">
                    <div className="min-w-0">
                      <span className="text-[8.5px] uppercase font-bold tracking-wider text-slate-400 mr-1">Credit:</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                        ₹{parseFloat(supplier.creditLimit || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                    <div className="min-w-0 text-right">
                      <span className="text-[8.5px] uppercase font-bold tracking-wider text-slate-400 mr-1">Bal:</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200 font-mono">
                        ₹{parseFloat(supplier.openingBalance || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </span>
                    </div>
                  </div>

                  {(supplier.gstin || supplier.pan || supplier.address) && (
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 space-y-0.5">
                      {(supplier.gstin || supplier.pan) && (
                        <div className="text-[9.5px] font-mono text-slate-400 dark:text-slate-500 flex flex-wrap gap-x-2">
                          {supplier.gstin && <span>GST: {supplier.gstin}</span>}
                          {supplier.pan && <span>PAN: {supplier.pan}</span>}
                        </div>
                      )}
                      {supplier.address && (
                        <p className="break-words line-clamp-2">
                          <span className="font-semibold text-slate-600 dark:text-slate-300">Addr:</span> {supplier.address}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Compact Table (>= lg) — zero overflow */}
        <div className="hidden lg:block w-full overflow-x-auto">
          <table className="w-full table-fixed text-left border-collapse text-[10.5px]">
            <thead className="bg-slate-50/90 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] uppercase tracking-wider font-bold select-none">
              <tr>
                <th className="py-1.5 px-1 text-center w-7">SN</th>
                <th
                  onClick={handleToggleSortName}
                  className="py-1.5 px-1.5 w-[15%] cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400"
                >
                  <div className="flex items-center gap-0.5 truncate">
                    <span>Name</span>
                    {sortBy === 'name_asc' ? <ArrowUp className="w-2.5 h-2.5 text-indigo-600 shrink-0" /> : sortBy === 'name_desc' ? <ArrowDown className="w-2.5 h-2.5 text-indigo-600 shrink-0" /> : <ArrowUpDown className="w-2.5 h-2.5 opacity-40 shrink-0" />}
                  </div>
                </th>
                <th
                  onClick={handleToggleSortContact}
                  className="py-1.5 px-1.5 w-[10%] cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400"
                >
                  <div className="flex items-center gap-0.5 truncate">
                    <span>Contact</span>
                    {sortBy === 'contact_asc' ? <ArrowUp className="w-2.5 h-2.5 text-indigo-600 shrink-0" /> : sortBy === 'contact_desc' ? <ArrowDown className="w-2.5 h-2.5 text-indigo-600 shrink-0" /> : <ArrowUpDown className="w-2.5 h-2.5 opacity-40 shrink-0" />}
                  </div>
                </th>
                <th
                  onClick={handleToggleSortPhone}
                  className="py-1.5 px-1.5 w-[82px] cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400"
                >
                  <div className="flex items-center gap-0.5 truncate">
                    <span>Phone</span>
                    {sortBy === 'phone_asc' ? <ArrowUp className="w-2.5 h-2.5 text-indigo-600 shrink-0" /> : sortBy === 'phone_desc' ? <ArrowDown className="w-2.5 h-2.5 text-indigo-600 shrink-0" /> : <ArrowUpDown className="w-2.5 h-2.5 opacity-40 shrink-0" />}
                  </div>
                </th>
                <th className="py-1.5 px-1.5 w-[16%] truncate">Email / Tax</th>
                <th
                  onClick={handleToggleSortCredit}
                  className="py-1.5 px-1.5 w-[72px] text-right cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400"
                >
                  <div className="flex items-center justify-end gap-0.5 truncate">
                    <span>Credit</span>
                    {sortBy === 'credit_asc' ? <ArrowUp className="w-2.5 h-2.5 text-indigo-600 shrink-0" /> : sortBy === 'credit_desc' ? <ArrowDown className="w-2.5 h-2.5 text-indigo-600 shrink-0" /> : <ArrowUpDown className="w-2.5 h-2.5 opacity-40 shrink-0" />}
                  </div>
                </th>
                <th
                  onClick={handleToggleSortBalance}
                  className="py-1.5 px-1.5 w-[72px] text-right cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400"
                >
                  <div className="flex items-center justify-end gap-0.5 truncate">
                    <span>Balance</span>
                    {sortBy === 'balance_asc' ? <ArrowUp className="w-2.5 h-2.5 text-indigo-600 shrink-0" /> : sortBy === 'balance_desc' ? <ArrowDown className="w-2.5 h-2.5 text-indigo-600 shrink-0" /> : <ArrowUpDown className="w-2.5 h-2.5 opacity-40 shrink-0" />}
                  </div>
                </th>
                <th
                  onClick={handleToggleSortType}
                  className="py-1.5 px-1 w-[50px] text-center cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400"
                >
                  <div className="flex items-center justify-center gap-0.5 truncate">
                    <span>Type</span>
                    {sortBy === 'balance_type' ? <ArrowUp className="w-2.5 h-2.5 text-indigo-600 shrink-0" /> : <ArrowUpDown className="w-2.5 h-2.5 opacity-40 shrink-0" />}
                  </div>
                </th>
                <th className="py-1.5 px-1.5 truncate">Address</th>
                <th className="py-1.5 px-1.5 w-[46px] text-right">Act</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {paginatedSuppliers.length === 0 ? (
                <tr>
                  <td colSpan={10} className="text-center py-8 text-slate-400 dark:text-slate-500 font-medium">
                    No suppliers found matching the criteria.
                  </td>
                </tr>
              ) : (
                paginatedSuppliers.map((supplier, index) => {
                  const computedIdx = (currentPage - 1) * itemsPerPage + index + 1;
                  return (
                    <tr
                      key={supplier.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-1.5 px-1 text-slate-400 text-center font-bold text-[10px]">{computedIdx}</td>
                      <td className="py-1.5 px-1.5 font-bold text-slate-900 dark:text-slate-100 truncate" title={supplier.name}>
                        {supplier.name}
                      </td>
                      <td className="py-1.5 px-1.5 font-medium text-slate-700 dark:text-slate-300 truncate" title={supplier.contactPerson || ''}>
                        {supplier.contactPerson || '—'}
                      </td>
                      <td className="py-1.5 px-1.5 font-semibold text-slate-700 dark:text-slate-300 font-mono truncate" title={supplier.phone || ''}>
                        {supplier.phone || '—'}
                      </td>
                      <td className="py-1.5 px-1.5 min-w-0">
                        <div className="truncate text-slate-600 dark:text-slate-300 leading-tight" title={supplier.email || ''}>
                          {supplier.email || '—'}
                        </div>
                        {(supplier.gstin || supplier.pan) && (
                          <div className="text-[9px] text-slate-400 font-mono truncate" title={`GST: ${supplier.gstin || '—'} | PAN: ${supplier.pan || '—'}`}>
                            {supplier.gstin || supplier.pan}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 px-1.5 text-right font-bold text-slate-800 dark:text-slate-200 font-mono text-[10px] truncate">
                        ₹{parseFloat(supplier.creditLimit || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      </td>
                      <td className="py-1.5 px-1.5 text-right font-bold text-slate-800 dark:text-slate-200 font-mono text-[10px] truncate">
                        ₹{parseFloat(supplier.openingBalance || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                      </td>
                      <td className="py-1.5 px-1 text-center">
                        <span
                          className={`inline-flex items-center px-1 py-0 rounded text-[8px] font-bold border uppercase ${
                            supplier.balanceType === 'CREDIT'
                              ? 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-400 dark:border-rose-900/60'
                              : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-400 dark:border-emerald-900/60'
                          }`}
                        >
                          {supplier.balanceType === 'DEBIT' ? 'DR' : 'CR'}
                        </span>
                      </td>
                      <td className="py-1.5 px-1.5 text-slate-500 dark:text-slate-400 truncate" title={supplier.address || ''}>
                        {supplier.address || '—'}
                      </td>
                      <td className="py-1.5 px-1.5 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-0.5">
                          <Link
                            to={`/parties/suppliers/edit/${supplier.id}`}
                            title="Edit supplier"
                            className="inline-flex items-center justify-center text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 p-1 rounded"
                          >
                            <Edit className="w-3 h-3" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleDelete(supplier.id)}
                            title="Delete supplier"
                            className="inline-flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 p-1 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Compact Pagination Footer */}
        <div className="px-2 py-1 border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/30 flex flex-col sm:flex-row justify-between items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400">
          <div className="text-center sm:text-left">
            {sortedAndFiltered.length > 0 ? (
              <span>
                Showing <strong className="text-slate-700 dark:text-slate-200">{(currentPage - 1) * itemsPerPage + 1}</strong>–
                <strong className="text-slate-700 dark:text-slate-200">{Math.min(currentPage * itemsPerPage, sortedAndFiltered.length)}</strong> of{' '}
                <strong className="text-slate-700 dark:text-slate-200">{sortedAndFiltered.length}</strong>
              </span>
            ) : (
              <span>0 suppliers</span>
            )}
          </div>

          {totalPages > 1 && (
            <div className="w-full sm:w-auto flex justify-center overflow-x-auto max-w-full">
              <Pagination
                currentPage={currentPage}
                totalPages={totalPages}
                onPageChange={setCurrentPage}
              />
            </div>
          )}

          <div className="flex items-center gap-1.5 text-[10px] text-slate-400 shrink-0">
            <span>Pg {currentPage}/{totalPages}</span>
            <div className="flex items-center gap-1 border-l border-slate-200 dark:border-slate-800 pl-1.5">
              <span>Rows:</span>
              <SearchableSelect
                value={itemsPerPage}
                onChange={(e) => {
                  setItemsPerPage(Number(e.target.value));
                  setCurrentPage(1);
                }}
                className="h-6 px-1.5 text-[10px] font-semibold border border-slate-200 dark:border-slate-700 rounded bg-white dark:bg-slate-950 text-slate-600 dark:text-slate-300"
              >
                <option value={10}>10</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </SearchableSelect>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
