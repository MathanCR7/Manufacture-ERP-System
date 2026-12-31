import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import {
  Search,
  RefreshCw,
  Users,
  ArrowUpDown,
  ArrowUp,
  ArrowDown
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow
} from '@/components/ui/table';
import DashboardBackButton from '@/components/ui/DashboardBackButton';
import Swal from 'sweetalert2';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import SearchableSelect from '@/components/ui/SearchableSelect';
import { Pagination } from '@/components/ui/Pagination';
import PortalAccountModal from '@/modules/customer-portal/components/PortalAccountModal';

const ACCOUNTS_PER_PAGE = 15;

const ACCESS_RANK = {
  ACTIVE: 1,
  DISABLED: 2,
  NO_LOGIN: 3
};

const MODE_SHORT_LABEL = {
  CASHFREE_ONLINE: 'Online',
  COD: 'COD',
  BANK_TRANSFER: 'Bank'
};

function getAccessStatus(acc) {
  if (!acc?.portalAccount) return 'NO_LOGIN';
  return acc.portalAccount.isActive ? 'ACTIVE' : 'DISABLED';
}

function SortIcon({ active, dir }) {
  if (!active) {
    return <ArrowUpDown className="w-3 h-3 text-slate-400/90 inline-block ml-1 shrink-0" />;
  }
  return dir === 'asc'
    ? <ArrowUp className="w-3 h-3 text-indigo-600 dark:text-indigo-400 inline-block ml-1 shrink-0" />
    : <ArrowDown className="w-3 h-3 text-indigo-600 dark:text-indigo-400 inline-block ml-1 shrink-0" />;
}

function AccessBadge({ status }) {
  if (status === 'ACTIVE') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70 whitespace-nowrap">
        Active
      </span>
    );
  }
  if (status === 'DISABLED') {
    return (
      <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] font-semibold bg-rose-50 text-rose-700 border border-rose-200/70 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70 whitespace-nowrap">
        Disabled
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[9.5px] font-semibold bg-amber-50 text-amber-800 border border-amber-200/70 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70 whitespace-nowrap">
      No login
    </span>
  );
}

export default function CustomerPortalAccountsPage() {
  const queryClient = useQueryClient();
  const [accountSearch, setAccountSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [accessFilter, setAccessFilter] = useState('ALL'); // 'ALL' | 'ACTIVE' | 'NO_LOGIN' | 'DISABLED'
  const [sortBy, setSortBy] = useState('customer'); // 'customer' | 'type' | 'contact' | 'username' | 'orders' | 'access'
  const [sortDir, setSortDir] = useState('asc');
  const [currentPage, setCurrentPage] = useState(1);
  const [copiedId, setCopiedId] = useState('');
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccountRow, setEditingAccountRow] = useState(null);
  const [modalCreateOnly, setModalCreateOnly] = useState(false);

  const {
    data: accountsRes,
    isLoading: accountsLoading,
    isFetching: accountsFetching,
    refetch: refetchAccounts
  } = useQuery({
    queryKey: ['cp-admin-accounts'],
    queryFn: () => api.get('/customer-portal/admin/accounts').then((r) => r.data)
  });

  const accounts = useMemo(() => accountsRes?.accounts || [], [accountsRes]);
  const bankDetails = accountsRes?.bankDetails || null;

  const availableTypes = useMemo(() => {
    const types = new Set(accounts.map((a) => String(a.customerType || '').trim()).filter(Boolean));
    return [...types].sort();
  }, [accounts]);

  const kpiStats = useMemo(() => {
    let active = 0;
    let noLogin = 0;
    let disabled = 0;
    let portalOrders = 0;

    accounts.forEach((a) => {
      const st = getAccessStatus(a);
      if (st === 'ACTIVE') active += 1;
      else if (st === 'DISABLED') disabled += 1;
      else noLogin += 1;
      portalOrders += Number(a.portalOrdersCount || 0);
    });

    return {
      totalCustomers: accounts.length,
      totalWithLogin: active + disabled,
      active,
      noLogin,
      disabled,
      portalOrders
    };
  }, [accounts]);

  const toggleSort = (col) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir(col === 'orders' ? 'desc' : 'asc');
    }
    setCurrentPage(1);
  };

  const clearFilters = () => {
    setAccountSearch('');
    setTypeFilter('ALL');
    setAccessFilter('ALL');
    setCurrentPage(1);
  };

  const filteredAccounts = useMemo(() => {
    const byDropdown = accounts.filter((a) => {
      if (typeFilter !== 'ALL' && String(a.customerType || '').toUpperCase() !== typeFilter.toUpperCase()) {
        return false;
      }
      if (accessFilter !== 'ALL' && getAccessStatus(a) !== accessFilter) {
        return false;
      }
      return true;
    });

    const searched = accountSearch.trim()
      ? fuzzyFilterAndSort(byDropdown, accountSearch, (a) => [
          a.name,
          a.phone,
          a.email,
          a.portalAccount?.username
        ])
      : byDropdown;

    const factor = sortDir === 'asc' ? 1 : -1;
    return [...searched].sort((a, b) => {
      if (sortBy === 'type') {
        return String(a.customerType || '').localeCompare(String(b.customerType || '')) * factor;
      }
      if (sortBy === 'contact') {
        return String(a.phone || a.email || '').localeCompare(String(b.phone || b.email || '')) * factor;
      }
      if (sortBy === 'username') {
        return String(a.portalAccount?.username || '').localeCompare(String(b.portalAccount?.username || '')) * factor;
      }
      if (sortBy === 'orders') {
        return (Number(a.portalOrdersCount || 0) - Number(b.portalOrdersCount || 0)) * factor;
      }
      if (sortBy === 'access') {
        return ((ACCESS_RANK[getAccessStatus(a)] ?? 9) - (ACCESS_RANK[getAccessStatus(b)] ?? 9)) * factor;
      }
      return String(a.name || '').localeCompare(String(b.name || '')) * factor;
    });
  }, [accounts, typeFilter, accessFilter, accountSearch, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredAccounts.length / ACCOUNTS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedAccounts = useMemo(() => {
    const start = (safePage - 1) * ACCOUNTS_PER_PAGE;
    return filteredAccounts.slice(start, start + ACCOUNTS_PER_PAGE);
  }, [filteredAccounts, safePage]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['cp-admin-accounts'] });
    queryClient.invalidateQueries({ queryKey: ['cp-admin-orders'] });
    queryClient.invalidateQueries({ queryKey: ['cp-pending-alerts'] });
  };

  const saveAccountMut = useMutation({
    mutationFn: (payload) => api.post('/customer-portal/admin/accounts', payload),
    onSuccess: (res) => {
      const data = res.data;
      // Immediately patch React Query cache so re-opening Edit shows the saved password with 0ms delay
      queryClient.setQueryData(['cp-admin-accounts'], (prev) => {
        if (!prev || !Array.isArray(prev.accounts)) return prev;
        const exists = prev.accounts.some((a) => a.customerId === data.customerId);
        if (!exists) return prev;
        return {
          ...prev,
          accounts: prev.accounts.map((a) =>
            a.customerId === data.customerId
              ? {
                  ...a,
                  portalAccount: {
                    ...(a.portalAccount || {}),
                    id: data.id,
                    username: data.username,
                    password: data.password ?? a.portalAccount?.password ?? null,
                    hasSavedPassword: Boolean(data.hasSavedPassword ?? a.portalAccount?.hasSavedPassword),
                    allowedPaymentModes: data.allowedPaymentModes || a.portalAccount?.allowedPaymentModes || [],
                    portalToken: data.portalToken,
                    loginUrl: data.loginUrl,
                    isActive: data.isActive
                  }
                }
              : a
          )
        };
      });
      invalidateAll();
      // Instant same-browser cross-tab push so an open /customer-portal/add-order tab updates in <2ms
      if (typeof BroadcastChannel !== 'undefined' && Array.isArray(data.allowedPaymentModes)) {
        try {
          const bc = new BroadcastChannel('horeca-cp-sync');
          bc.postMessage({
            type: 'payment-modes-updated',
            portalAccountId: data.id,
            customerId: data.customerId,
            allowedPaymentModes: data.allowedPaymentModes
          });
          bc.close();
        } catch {
          // non-blocking
        }
      }
      setAccountModalOpen(false);
      setEditingAccountRow(null);
      setModalCreateOnly(false);
      const modeBadges = (data.allowedPaymentModes || [])
        .map((m) => MODE_SHORT_LABEL[m] || m)
        .join(', ');
      Swal.fire({
        icon: 'success',
        title: 'Customer Portal Access Ready',
        html: `<div style="text-align:left;font-size:12px;line-height:1.55">
          <p><strong>Customer:</strong> ${data.customerName}</p>
          <p><strong>Username:</strong> <code>${data.username}</code></p>
          ${data.hasSavedPassword ? '<p><strong>Password Vault:</strong> Saved securely (visible instantly in Edit)</p>' : ''}
          <p><strong>Allowed Payments:</strong> ${modeBadges || 'All'}</p>
          <p><strong>Auto-Login Link:</strong><br/><a href="${data.loginUrl}" target="_blank" style="color:#4f46e5;word-break:break-all">${data.loginUrl}</a></p>
        </div>`
      });
    },
    onError: (err) => {
      Swal.fire({ icon: 'error', title: 'Failed', text: err.response?.data?.error || err.message });
    }
  });

  const toggleAccountMut = useMutation({
    mutationFn: ({ id, regenerateLink }) =>
      api.patch(`/customer-portal/admin/accounts/${id}/toggle`, { regenerateLink }),
    onSuccess: () => invalidateAll()
  });

  const handleCopy = (text, key) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(key);
    setTimeout(() => setCopiedId(''), 1800);
  };

  const openCreateModal = (row = null) => {
    setEditingAccountRow(row);
    setModalCreateOnly(true);
    setAccountModalOpen(true);
  };

  const openEditModal = (row) => {
    setEditingAccountRow(row);
    setModalCreateOnly(false);
    setAccountModalOpen(true);
  };

  const hasActiveFilters = Boolean(
    accountSearch.trim() || typeFilter !== 'ALL' || accessFilter !== 'ALL'
  );

  return (
    <div className="w-full max-w-full overflow-x-hidden px-2 sm:px-3 py-2 space-y-2 text-[11px]">
      <DashboardBackButton />

      {/* Top Header Banner Card */}
      <div className="rounded-xl border border-indigo-200/80 dark:border-indigo-900/60 bg-gradient-to-r from-[#f3f5ff] via-[#f6f7ff] to-[#eef1ff] dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/40 px-3 py-2.5 sm:px-4 sm:py-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2 shadow-[0_1px_2px_rgba(79,70,229,0.06)]">
        <div className="min-w-0">
          <h1 className="text-[15px] sm:text-[17px] font-black text-slate-900 dark:text-white tracking-tight leading-tight break-words">
            Customer Logins &amp; Links
          </h1>
          <p className="text-[10.5px] sm:text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 break-words">
            {kpiStats.totalWithLogin} of {kpiStats.totalCustomers} customers have portal access ({kpiStats.active} active)
          </p>
        </div>

        <div className="grid grid-cols-2 sm:flex sm:items-center sm:flex-wrap gap-1.5 w-full lg:w-auto lg:shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={() => window.open('/customer-portal/login', '_blank')}
            className="h-7 sm:h-8 w-full sm:w-auto px-2.5 rounded-lg text-[10.5px] sm:text-[11px] font-semibold bg-white dark:bg-slate-950 border-slate-300/90 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer justify-center whitespace-nowrap min-w-0"
          >
            <span className="sm:hidden truncate">Open Storefront</span>
            <span className="hidden sm:inline">Open Customer Storefront</span>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => refetchAccounts()}
            className="h-7 sm:h-8 w-full sm:w-auto px-2.5 rounded-lg text-[10.5px] sm:text-[11px] font-semibold bg-white dark:bg-slate-950 border-slate-300/90 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer justify-center"
          >
            <RefreshCw className={`w-3 h-3 mr-1 shrink-0 ${accountsFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => openCreateModal(null)}
            className="col-span-2 sm:col-span-1 h-7 sm:h-8 w-full sm:w-auto px-3 rounded-lg bg-[#4F46E5] hover:bg-indigo-700 text-white text-[10.5px] sm:text-[11px] font-semibold shadow-xs cursor-pointer justify-center"
          >
            New Customer &amp; Portal Login
          </Button>
        </div>
      </div>

      {/* 5-Card KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2">
        {[
          {
            label: 'Total customers',
            val: kpiStats.totalCustomers,
            topBorder: 'border-t-[#4F46E5] dark:border-t-indigo-500',
            valCls: 'text-[#4F46E5] dark:text-indigo-400',
            filterVal: 'ALL',
            tintWhenActive: 'bg-[#F3F4FF] dark:bg-indigo-950/35 border-indigo-200 dark:border-indigo-800'
          },
          {
            label: 'Active',
            val: kpiStats.active,
            topBorder: 'border-t-[#047857] dark:border-t-emerald-500',
            valCls: 'text-[#047857] dark:text-emerald-400',
            filterVal: 'ACTIVE',
            tintWhenActive: 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
          },
          {
            label: 'No login',
            val: kpiStats.noLogin,
            topBorder: 'border-t-[#B45309] dark:border-t-amber-500',
            valCls: 'text-[#B45309] dark:text-amber-400',
            filterVal: 'NO_LOGIN',
            tintWhenActive: 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800'
          },
          {
            label: 'Disabled',
            val: kpiStats.disabled,
            topBorder: 'border-t-[#DC2626] dark:border-t-rose-500',
            valCls: 'text-[#DC2626] dark:text-rose-400',
            filterVal: 'DISABLED',
            tintWhenActive: 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800'
          }
        ].map((k) => {
          const isActive = accessFilter === k.filterVal;
          return (
            <button
              key={k.label}
              type="button"
              onClick={() => {
                setAccessFilter((prev) => (prev === k.filterVal ? 'ALL' : k.filterVal));
                setCurrentPage(1);
              }}
              className={`text-left border border-t-[3px] ${k.topBorder} rounded-lg px-2.5 py-2 sm:px-3 sm:py-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm transition-all cursor-pointer min-w-0 ${
                isActive
                  ? k.tintWhenActive
                  : 'bg-white dark:bg-slate-900 border-slate-200/90 dark:border-slate-800'
              }`}
            >
              <div className="text-[10px] sm:text-[10.5px] font-medium text-slate-600 dark:text-slate-400 truncate">
                {k.label}
              </div>
              <div className={`text-lg sm:text-xl font-black mt-0.5 leading-tight tabular-nums ${k.valCls}`}>
                {k.val}
              </div>
            </button>
          );
        })}

        {/* 5th Card: Total Portal Orders */}
        <button
          type="button"
          onClick={() => {
            setAccessFilter('ALL');
            setSortBy('orders');
            setSortDir('desc');
            setCurrentPage(1);
          }}
          className="col-span-2 md:col-span-2 lg:col-span-1 text-left bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 border-t-[3px] border-t-[#0369A1] dark:border-t-sky-500 rounded-lg px-2.5 py-2 sm:px-3 sm:py-2 shadow-[0_1px_2px_rgba(15,23,42,0.03)] hover:shadow-sm transition-all cursor-pointer min-w-0"
        >
          <div className="text-[10px] sm:text-[10.5px] font-medium text-slate-600 dark:text-slate-400 truncate">
            Portal orders
          </div>
          <div className="text-lg sm:text-xl font-black mt-0.5 leading-tight tabular-nums text-[#0369A1] dark:text-sky-400">
            {kpiStats.portalOrders}
          </div>
        </button>
      </div>

      {/* Unified Accounts Table Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-xl shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden w-full">
        {/* Toolbar */}
        <div className="p-2 sm:px-3 sm:py-2 border-b border-slate-100 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center gap-1.5 sm:gap-2">
          <div className="relative w-full lg:flex-1 lg:min-w-0">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-10" />
            <Input
              value={accountSearch}
              onChange={(e) => {
                setAccountSearch(e.target.value);
                setCurrentPage(1);
              }}
              placeholder="Search name, phone, email, username"
              className="h-8 pl-8 pr-2.5 text-[11px] rounded-lg border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center sm:flex-wrap lg:flex-nowrap gap-1.5 w-full lg:w-auto lg:shrink-0">
            <SearchableSelect
              value={typeFilter}
              onChange={(e) => {
                setTypeFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="h-8 w-full sm:w-auto px-2.5 text-[11px] font-medium rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 min-w-0 sm:min-w-[96px]"
              aria-label="Filter by customer type"
            >
              <option value="ALL">All types</option>
              {availableTypes.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </SearchableSelect>

            <SearchableSelect
              value={accessFilter}
              onChange={(e) => {
                setAccessFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="h-8 w-full sm:w-auto px-2.5 text-[11px] font-medium rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 min-w-0 sm:min-w-[104px]"
              aria-label="Filter by portal access status"
            >
              <option value="ALL">All access</option>
              <option value="ACTIVE">Active</option>
              <option value="NO_LOGIN">No login</option>
              <option value="DISABLED">Disabled</option>
            </SearchableSelect>

            {/* Mobile & Tablet Sort Selector (Hidden on desktop where table headers sort) */}
            <div className="col-span-2 sm:col-span-1 lg:hidden">
              <SearchableSelect
                value={`${sortBy}:${sortDir}`}
                onChange={(e) => {
                  const [nextCol, nextDir] = String(e.target.value).split(':');
                  if (nextCol) setSortBy(nextCol);
                  if (nextDir) setSortDir(nextDir);
                  setCurrentPage(1);
                }}
                className="h-8 w-full sm:w-auto px-2.5 text-[11px] font-medium rounded-lg border border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 min-w-0 sm:min-w-[128px]"
                aria-label="Sort customer accounts"
              >
                <option value="customer:asc">Sort: Name (A–Z)</option>
                <option value="customer:desc">Sort: Name (Z–A)</option>
                <option value="orders:desc">Sort: Most orders</option>
                <option value="orders:asc">Sort: Fewest orders</option>
                <option value="access:asc">Sort: Access status</option>
                <option value="type:asc">Sort: Customer type</option>
              </SearchableSelect>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={clearFilters}
              disabled={!hasActiveFilters}
              className="h-8 w-full sm:w-auto px-2.5 rounded-lg border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer justify-center"
            >
              Clear
            </Button>

            <span className="flex items-center justify-end sm:justify-start text-[10.5px] text-slate-500 dark:text-slate-400 whitespace-nowrap sm:pl-1">
              {filteredAccounts.length} / {accounts.length}
            </span>
          </div>
        </div>

        {accountsLoading ? (
          <div className="p-8 text-center text-slate-400 text-[11px]">Loading customers...</div>
        ) : filteredAccounts.length === 0 ? (
          <div className="p-10 text-center text-slate-400">
            <Users className="w-7 h-7 mx-auto mb-2 opacity-30" />
            <p className="font-bold text-slate-700 dark:text-slate-200 text-xs">
              No customers match your search
            </p>
            <p className="text-[11px] mt-1">Clear your filters or add a new customer portal login.</p>
          </div>
        ) : (
          <>
            {/* Mobile & Tablet Cards (< 1024px) — 1 col on mobile, 2 cols on tablet */}
            <div className="lg:hidden divide-y divide-slate-100 dark:divide-slate-800 md:divide-y-0 md:grid md:grid-cols-2 md:gap-2 md:p-2.5 md:bg-slate-50/40 dark:md:bg-slate-950/25">
              {paginatedAccounts.map((acc) => {
                const accessSt = getAccessStatus(acc);
                const hasPortal = Boolean(acc.portalAccount);
                const modes = acc.portalAccount?.allowedPaymentModes || [];
                const restrictedLabel =
                  hasPortal && modes.length > 0 && modes.length < 3
                    ? modes.map((m) => MODE_SHORT_LABEL[m] || m).join(' • ')
                    : '';

                return (
                  <div
                    key={acc.customerId}
                    className="p-2.5 sm:p-3 space-y-2 min-w-0 bg-white dark:bg-slate-900 md:flex md:flex-col md:justify-between md:rounded-lg md:border md:border-slate-200/80 dark:md:border-slate-800 md:shadow-2xs"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-1.5 min-w-0">
                        <div className="min-w-0">
                          <div className="font-extrabold text-[12px] text-slate-900 dark:text-white break-words leading-snug">
                            {acc.name}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 break-all sm:break-words">
                            {acc.phone || '—'}{acc.email ? ` • ${acc.email}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center flex-wrap gap-1 shrink-0">
                          <span className="px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700 whitespace-nowrap">
                            {acc.customerType}
                          </span>
                          <AccessBadge status={accessSt} />
                        </div>
                      </div>

                      <div className="flex items-center flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-slate-600 dark:text-slate-300 bg-slate-50/80 dark:bg-slate-950/50 rounded-md px-2 py-1.5 border border-slate-100 dark:border-slate-800/80">
                        <span className="min-w-0 break-all">
                          User:{' '}
                          <strong className="font-mono text-slate-900 dark:text-white">
                            {acc.portalAccount?.username || '—'}
                          </strong>
                        </span>
                        <span className="whitespace-nowrap">
                          Orders: <strong className="tabular-nums text-slate-900 dark:text-white">{acc.portalOrdersCount || 0}</strong>
                        </span>
                        {restrictedLabel && (
                          <span className="px-1.5 py-0.5 rounded-full text-[9px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 dark:bg-indigo-950/60 dark:text-indigo-300 dark:border-indigo-800 whitespace-nowrap">
                            {restrictedLabel} only
                          </span>
                        )}
                      </div>
                    </div>

                    <div className={hasPortal ? 'grid grid-cols-2 sm:flex sm:items-center sm:flex-wrap gap-1.5 pt-0.5' : 'pt-0.5'}>
                      {hasPortal ? (
                        <>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleCopy(acc.portalAccount.loginUrl, `url-${acc.customerId}`)}
                            className="h-8 sm:h-7 w-full sm:w-auto px-2 rounded-md text-[10.5px] font-semibold cursor-pointer justify-center"
                          >
                            {copiedId === `url-${acc.customerId}` ? 'Link copied' : 'Copy link'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              handleCopy(
                                `Hello ${acc.name},\nAccess your online order portal here:\n${acc.portalAccount.loginUrl}\nUsername: ${acc.portalAccount.username}\n(You can also sign in directly via the auto-login link.)`,
                                `invite-${acc.customerId}`
                              )
                            }
                            className="h-8 sm:h-7 w-full sm:w-auto px-2 rounded-md text-[10.5px] font-semibold cursor-pointer justify-center"
                          >
                            {copiedId === `invite-${acc.customerId}` ? 'Invite copied' : 'Copy invite'}
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={toggleAccountMut.isPending}
                            onClick={() =>
                              toggleAccountMut.mutate({ id: acc.portalAccount.id, regenerateLink: false })
                            }
                            className="h-8 sm:h-7 w-full sm:w-auto px-2 rounded-md text-[10.5px] font-semibold cursor-pointer justify-center"
                          >
                            {acc.portalAccount.isActive ? 'Disable' : 'Enable'}
                          </Button>
                          <Button
                            size="sm"
                            onClick={() => openEditModal(acc)}
                            className="h-8 sm:h-7 w-full sm:w-auto px-2.5 rounded-md text-[10.5px] font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white cursor-pointer justify-center"
                          >
                            Edit
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          onClick={() => openCreateModal(acc)}
                          className="h-8 sm:h-7 w-full sm:w-auto px-3 rounded-md text-[10.5px] font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white cursor-pointer justify-center"
                        >
                          Create login &amp; link
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Full-Screen Table (>= 1024px) — Fixed layout, ZERO horizontal overflow */}
            <div className="hidden lg:block w-full overflow-hidden">
              <Table containerClassName="none" className="w-full table-fixed text-[11px] border-collapse">
                <TableHeader className="bg-[#F6F7FC] dark:bg-slate-950/75 border-b border-slate-200/80 dark:border-slate-800">
                  <TableRow className="hover:bg-transparent">
                    {[
                      { key: 'customer', label: 'Customer', width: 'w-[20%]' },
                      { key: 'type', label: 'Type', width: 'w-[8%]' },
                      { key: 'contact', label: 'Contact', width: 'w-[17%]' },
                      { key: 'username', label: 'Username', width: 'w-[12%]' },
                      { key: 'orders', label: 'Orders', width: 'w-[6%]' },
                      { key: 'access', label: 'Access', width: 'w-[9%]' }
                    ].map((col) => (
                      <TableHead
                        key={col.key}
                        className={`h-8 px-2 text-[10px] font-bold text-slate-600 dark:text-slate-300 ${col.width} whitespace-nowrap`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleSort(col.key)}
                          className="inline-flex items-center max-w-full hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors cursor-pointer"
                        >
                          <span className="truncate">{col.label}</span>
                          <SortIcon active={sortBy === col.key} dir={sortDir} />
                        </button>
                      </TableHead>
                    ))}
                    <TableHead className="h-8 px-2 text-[10px] font-bold text-slate-500 dark:text-slate-400 w-[28%] whitespace-nowrap">
                      Actions
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody className="divide-y divide-slate-100 dark:divide-slate-800/90">
                  {paginatedAccounts.map((acc) => {
                    const accessSt = getAccessStatus(acc);
                    const hasPortal = Boolean(acc.portalAccount);
                    const modes = acc.portalAccount?.allowedPaymentModes || [];
                    const restrictedLabel =
                      hasPortal && modes.length > 0 && modes.length < 3
                        ? modes.map((m) => MODE_SHORT_LABEL[m] || m).join(' • ')
                        : '';

                    return (
                      <TableRow
                        key={acc.customerId}
                        className="hover:bg-slate-50/75 dark:hover:bg-slate-800/30"
                      >
                        {/* Customer */}
                        <TableCell className="px-2 py-2 font-bold text-[11px] text-slate-900 dark:text-white min-w-0">
                          <div className="truncate" title={acc.name}>
                            {acc.name}
                          </div>
                        </TableCell>

                        {/* Type */}
                        <TableCell className="px-2 py-2 min-w-0">
                          <span
                            className="inline-flex max-w-full items-center px-1.5 py-0.5 rounded-full text-[9.5px] font-bold bg-[#F1F3F9] dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/60 dark:border-slate-700 truncate"
                            title={acc.customerType}
                          >
                            {acc.customerType}
                          </span>
                        </TableCell>

                        {/* Contact */}
                        <TableCell className="px-2 py-2 min-w-0">
                          <div className="text-[10.5px] text-slate-800 dark:text-slate-200 font-medium truncate" title={acc.phone || ''}>
                            {acc.phone || '—'}
                          </div>
                          {acc.email && (
                            <div className="text-[9.5px] text-slate-500 dark:text-slate-400 truncate" title={acc.email}>
                              {acc.email}
                            </div>
                          )}
                        </TableCell>

                        {/* Username */}
                        <TableCell className="px-2 py-2 min-w-0">
                          <div className="font-mono text-[10.5px] text-slate-800 dark:text-slate-200 truncate" title={acc.portalAccount?.username || ''}>
                            {acc.portalAccount?.username || '—'}
                          </div>
                          {restrictedLabel && (
                            <div className="text-[9px] font-semibold text-indigo-600 dark:text-indigo-400 mt-0.5 truncate" title={`${restrictedLabel} only`}>
                              {restrictedLabel} only
                            </div>
                          )}
                        </TableCell>

                        {/* Orders */}
                        <TableCell className="px-2 py-2 text-[10.5px] font-semibold text-slate-800 dark:text-slate-200 tabular-nums">
                          {acc.portalOrdersCount || 0}
                        </TableCell>

                        {/* Portal access */}
                        <TableCell className="px-2 py-2 min-w-0">
                          <AccessBadge status={accessSt} />
                        </TableCell>

                        {/* Actions */}
                        <TableCell className="px-2 py-2 min-w-0">
                          {hasPortal ? (
                            <div className="flex flex-wrap items-center gap-1">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleCopy(acc.portalAccount.loginUrl, `url-${acc.customerId}`)}
                                className="h-6 px-2 rounded-md text-[10px] font-medium bg-white dark:bg-slate-950 border-slate-200/90 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                              >
                                {copiedId === `url-${acc.customerId}` ? 'Copied' : 'Copy link'}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  handleCopy(
                                    `Hello ${acc.name},\nAccess your online order portal here:\n${acc.portalAccount.loginUrl}\nUsername: ${acc.portalAccount.username}\n(You can also sign in directly via the auto-login link.)`,
                                    `invite-${acc.customerId}`
                                  )
                                }
                                className="h-6 px-2 rounded-md text-[10px] font-medium bg-white dark:bg-slate-950 border-slate-200/90 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                              >
                                {copiedId === `invite-${acc.customerId}` ? 'Copied' : 'Copy invite'}
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                disabled={toggleAccountMut.isPending}
                                onClick={() =>
                                  toggleAccountMut.mutate({ id: acc.portalAccount.id, regenerateLink: false })
                                }
                                className="h-6 px-2 rounded-md text-[10px] font-medium bg-white dark:bg-slate-950 border-slate-200/90 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                              >
                                {acc.portalAccount.isActive ? 'Disable' : 'Enable'}
                              </Button>
                              <Button
                                size="sm"
                                onClick={() => openEditModal(acc)}
                                className="h-6 px-2.5 rounded-md text-[10px] font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white shadow-2xs cursor-pointer whitespace-nowrap"
                              >
                                Edit
                              </Button>
                            </div>
                          ) : (
                            <Button
                              size="sm"
                              onClick={() => openCreateModal(acc)}
                              className="h-6 px-2.5 rounded-md text-[10px] font-semibold bg-[#4F46E5] hover:bg-indigo-700 text-white shadow-2xs cursor-pointer whitespace-nowrap"
                            >
                              Create login &amp; link
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Reusable Pagination (15 accounts per page) */}
            <div className="border-t border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 px-2 py-1">
              <Pagination
                currentPage={safePage}
                totalPages={totalPages}
                totalRecords={filteredAccounts.length}
                pageSize={ACCOUNTS_PER_PAGE}
                onPageChange={(page) =>
                  setCurrentPage(Math.max(1, Math.min(Number(page) || 1, totalPages)))
                }
              />
            </div>
          </>
        )}
      </div>

      {/* Shared Create / Edit Portal Account Modal */}
      <PortalAccountModal
        open={accountModalOpen}
        existingAccountRow={editingAccountRow}
        accounts={accounts}
        bankDetails={bankDetails}
        createOnly={modalCreateOnly}
        isSaving={saveAccountMut.isPending}
        onClose={() => {
          setAccountModalOpen(false);
          setEditingAccountRow(null);
          setModalCreateOnly(false);
        }}
        onSave={(payload) => saveAccountMut.mutate(payload)}
      />
    </div>
  );
}
