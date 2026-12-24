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
  Users,
} from 'lucide-react';
import { api } from '@/lib/axios';
import { Skeleton } from '@/components/ui/skeleton';
import AddCustomerPage from './AddCustomerPage';
import { Pagination } from '@/components/ui/Pagination';
import Swal from 'sweetalert2';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import SearchableSelect from '@/components/ui/SearchableSelect';

const CUSTOMER_TYPE_BADGE = {
  B2B: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/60',
  RETAIL: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/60',
  WHOLESALE: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/60',
  DISTRIBUTOR: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/60',
};

export default function CustomerListPage() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const [view, setView] = useState({ type: 'list', prefill: null });

  useEffect(() => {
    if (
      location.pathname === '/parties/customers/add' ||
      location.pathname.startsWith('/parties/customers/edit/') ||
      location.state
    ) {
      setView({ type: 'create', prefill: location.state });
    } else {
      setView({ type: 'list', prefill: null });
    }
  }, [location]);

  // Search, Filter & Sort State
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('name_asc');

  // Pagination State
  const [currentPage, setCurrentPage] = useState(1);
  const [itemsPerPage, setItemsPerPage] = useState(10);

  const { data: customers = [], isLoading } = useQuery({
    queryKey: ['customers'],
    queryFn: async () => {
      const response = await api.get('/parties/customers');
      return response.data || [];
    },
  });

  const deleteMutation = useMutation({
    mutationFn: async (id) => {
      await api.delete(`/parties/customers/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
    },
  });

  const handleDelete = (id) => {
    Swal.fire({
      title: 'Delete Customer?',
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

  const sortedAndFiltered = useMemo(() => {
    const result = (customers || []).filter((c) => {
      const matchesSearch =
        !searchTerm.trim() ||
        fuzzyMatch([c.name, c.phone, c.email, c.gstin, c.address, c.note, c.customerType], searchTerm);
      const matchesType = typeFilter === 'ALL' || (c.customerType || 'B2B') === typeFilter;
      const matchesStatus = statusFilter === 'ALL' || (c.status || 'ACTIVE') === statusFilter;
      return matchesSearch && matchesType && matchesStatus;
    });

    result.sort((a, b) => {
      if (sortBy === 'name_asc') {
        return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
      }
      if (sortBy === 'name_desc') {
        return (b.name || '').localeCompare(a.name || '', undefined, { sensitivity: 'base' });
      }
      if (sortBy === 'phone_asc') {
        return (a.phone || '').localeCompare(b.phone || '', undefined, { numeric: true });
      }
      if (sortBy === 'phone_desc') {
        return (b.phone || '').localeCompare(a.phone || '', undefined, { numeric: true });
      }
      if (sortBy === 'latest') {
        return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
      }
      if (sortBy === 'oldest') {
        return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
      }
      return 0;
    });

    return result;
  }, [customers, searchTerm, typeFilter, statusFilter, sortBy]);

  const totalPages = Math.ceil(sortedAndFiltered.length / itemsPerPage) || 1;
  const paginatedCustomers = useMemo(() => {
    const startIndex = (currentPage - 1) * itemsPerPage;
    return sortedAndFiltered.slice(startIndex, startIndex + itemsPerPage);
  }, [sortedAndFiltered, currentPage, itemsPerPage]);

  const handleToggleSortName = () => {
    setSortBy((prev) => (prev === 'name_asc' ? 'name_desc' : 'name_asc'));
    setCurrentPage(1);
  };

  const handleToggleSortPhone = () => {
    setSortBy((prev) => (prev === 'phone_asc' ? 'phone_desc' : 'phone_asc'));
    setCurrentPage(1);
  };

  const isFilterActive =
    Boolean(searchTerm) || typeFilter !== 'ALL' || statusFilter !== 'ALL' || sortBy !== 'name_asc';

  const handleResetFilters = () => {
    setSearchTerm('');
    setTypeFilter('ALL');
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
    return <AddCustomerPage />;
  }

  return (
    <div className="w-full max-w-full overflow-x-clip px-1.5 sm:px-2.5 py-1.5 space-y-1.5 text-[11px]">
      {/* Compact Header */}
      <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-md bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center border border-indigo-100 dark:border-indigo-800 shrink-0">
            <Users className="w-3.5 h-3.5" />
          </div>
          <h1 className="text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate">
            Customers
          </h1>
          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800 shrink-0">
            {customers.length}
          </span>
        </div>

        <Link
          to="/parties/customers/add"
          className="h-7 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-[11px] font-semibold transition-all cursor-pointer inline-flex items-center justify-center gap-1 shrink-0 whitespace-nowrap"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Customer</span>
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
              placeholder="Search name, phone, email, GSTIN..."
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value);
                setCurrentPage(1);
              }}
              className="w-full h-7 pl-7 pr-6 border border-slate-200 dark:border-slate-700/80 rounded-lg text-[11px] bg-white dark:bg-slate-950 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500/30 focus:border-indigo-500 placeholder:text-slate-400"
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
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value);
                  setCurrentPage(1);
                }}
                className="w-full sm:w-28 h-7 px-2 text-[10.5px] font-medium border border-slate-200 dark:border-slate-700/80 rounded-lg bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200"
              >
                <option value="ALL">Type: All</option>
                <option value="B2B">B2B</option>
                <option value="RETAIL">Retail</option>
                <option value="WHOLESALE">Wholesale</option>
                <option value="DISTRIBUTOR">Distributor</option>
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
              <div className="relative flex-1 sm:flex-none sm:w-40 min-w-0">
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
                  <option value="phone_asc">Phone (Asc)</option>
                  <option value="phone_desc">Phone (Desc)</option>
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
          {paginatedCustomers.length === 0 ? (
            <div className="text-center py-8 px-3 text-slate-400 dark:text-slate-500 text-[11px] font-medium">
              No customers found.
            </div>
          ) : (
            paginatedCustomers.map((customer, index) => {
              const computedIdx = (currentPage - 1) * itemsPerPage + index + 1;
              const cType = customer.customerType || 'B2B';
              return (
                <div
                  key={customer.id}
                  className="p-2 sm:p-2.5 space-y-1 hover:bg-slate-50/60 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1">
                        <span className="text-[9.5px] font-bold text-slate-400">#{computedIdx}</span>
                        <span className="font-bold text-slate-900 dark:text-slate-100 text-[11.5px] break-words leading-tight">
                          {customer.name}
                        </span>
                        <span
                          className={`inline-flex items-center px-1.5 py-0 rounded-full text-[8.5px] font-bold border uppercase tracking-wide ${
                            CUSTOMER_TYPE_BADGE[cType] || CUSTOMER_TYPE_BADGE.B2B
                          }`}
                        >
                          {cType}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[10.5px]">
                        <span className="font-semibold text-slate-700 dark:text-slate-300 font-mono">
                          {customer.phone}
                        </span>
                        {customer.email && (
                          <span className="text-slate-500 dark:text-slate-400 break-all">
                            {customer.email}
                          </span>
                        )}
                        {customer.gstin && (
                          <span className="text-[9.5px] font-mono font-semibold text-slate-500 dark:text-slate-400">
                            GST: {customer.gstin}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Link
                        to={`/parties/customers/edit/${customer.id}`}
                        title="Edit customer"
                        className="inline-flex items-center justify-center text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 p-1 rounded-md border border-indigo-100 dark:border-indigo-900/60"
                      >
                        <Edit className="w-3 h-3" />
                      </Link>
                      <button
                        type="button"
                        onClick={() => handleDelete(customer.id)}
                        title="Delete customer"
                        className="inline-flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 p-1 rounded-md cursor-pointer border border-rose-100 dark:border-rose-900/60"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>

                  {(customer.address || customer.note) && (
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 space-y-0.5">
                      {customer.address && (
                        <p className="break-words line-clamp-2">
                          <span className="font-semibold text-slate-600 dark:text-slate-300">Addr:</span>{' '}
                          {customer.address}
                        </p>
                      )}
                      {customer.note && (
                        <p className="break-words line-clamp-1">
                          <span className="font-semibold text-slate-600 dark:text-slate-300">Note:</span>{' '}
                          {customer.note}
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
            <thead className="bg-slate-50/90 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800 text-[9.5px] uppercase tracking-wider font-bold">
              <tr>
                <th className="py-1.5 px-1.5 w-9 text-center">SN</th>
                <th
                  onClick={handleToggleSortName}
                  className="py-1.5 px-2 w-[20%] cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 select-none"
                >
                  <div className="flex items-center gap-1">
                    <span>Name</span>
                    {sortBy === 'name_asc' ? (
                      <ArrowUp className="w-2.5 h-2.5 text-indigo-600" />
                    ) : sortBy === 'name_desc' ? (
                      <ArrowDown className="w-2.5 h-2.5 text-indigo-600" />
                    ) : (
                      <ArrowUpDown className="w-2.5 h-2.5 opacity-40" />
                    )}
                  </div>
                </th>
                <th
                  onClick={handleToggleSortPhone}
                  className="py-1.5 px-2 w-[100px] cursor-pointer hover:text-indigo-600 dark:hover:text-indigo-400 select-none"
                >
                  <div className="flex items-center gap-1">
                    <span>Phone</span>
                    {sortBy === 'phone_asc' ? (
                      <ArrowUp className="w-2.5 h-2.5 text-indigo-600" />
                    ) : sortBy === 'phone_desc' ? (
                      <ArrowDown className="w-2.5 h-2.5 text-indigo-600" />
                    ) : (
                      <ArrowUpDown className="w-2.5 h-2.5 opacity-40" />
                    )}
                  </div>
                </th>
                <th className="py-1.5 px-2 w-[17%]">Email</th>
                <th className="py-1.5 px-2">Address</th>
                <th className="py-1.5 px-2 w-[11%]">Note</th>
                <th className="py-1.5 px-2 w-[9%]">Added By</th>
                <th className="py-1.5 px-1.5 w-[58px] text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {paginatedCustomers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-slate-400 dark:text-slate-500 font-medium">
                    No customers found matching filter criteria.
                  </td>
                </tr>
              ) : (
                paginatedCustomers.map((customer, index) => {
                  const computedIdx = (currentPage - 1) * itemsPerPage + index + 1;
                  const cType = customer.customerType || 'B2B';
                  return (
                    <tr
                      key={customer.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-1.5 px-2 text-slate-400 text-center font-bold text-[10px]">
                        {computedIdx}
                      </td>
                      <td className="py-1.5 px-2 min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="font-bold text-slate-900 dark:text-slate-100 truncate"
                            title={customer.name}
                          >
                            {customer.name}
                          </span>
                          <span
                            className={`px-1 py-0 rounded text-[8px] font-bold border uppercase shrink-0 ${
                              CUSTOMER_TYPE_BADGE[cType] || CUSTOMER_TYPE_BADGE.B2B
                            }`}
                          >
                            {cType}
                          </span>
                        </div>
                        {customer.gstin && (
                          <div className="text-[9px] font-mono text-slate-400 truncate" title={customer.gstin}>
                            {customer.gstin}
                          </div>
                        )}
                      </td>
                      <td className="py-1.5 px-2 font-semibold text-slate-700 dark:text-slate-300 font-mono truncate">
                        {customer.phone}
                      </td>
                      <td className="py-1.5 px-2 text-slate-500 dark:text-slate-400 truncate" title={customer.email || ''}>
                        {customer.email || '—'}
                      </td>
                      <td className="py-1.5 px-2 text-slate-500 dark:text-slate-400 truncate" title={customer.address || ''}>
                        {customer.address || '—'}
                      </td>
                      <td className="py-1.5 px-2 text-slate-500 dark:text-slate-400 truncate" title={customer.note || ''}>
                        {customer.note || '—'}
                      </td>
                      <td className="py-1.5 px-2 text-slate-600 dark:text-slate-400 font-medium text-[10px] truncate" title={customer.user?.name || 'Admin'}>
                        {customer.user?.name || 'Admin'}
                      </td>
                      <td className="py-1.5 px-2 text-right whitespace-nowrap">
                        <div className="flex items-center justify-end gap-0.5">
                          <Link
                            to={`/parties/customers/edit/${customer.id}`}
                            title="Edit customer"
                            className="inline-flex items-center justify-center text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-950/50 p-1 rounded"
                          >
                            <Edit className="w-3 h-3" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => handleDelete(customer.id)}
                            title="Delete customer"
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
              <span>0 customers</span>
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
