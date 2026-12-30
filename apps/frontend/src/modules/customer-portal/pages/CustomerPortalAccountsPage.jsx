import { useMemo, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import {
  Search,
  Plus,
  RefreshCw,
  Copy,
  Check,
  Key,
  Link as LinkIcon,
  Users
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import DashboardBackButton from '@/components/ui/DashboardBackButton';
import Swal from 'sweetalert2';
import { fuzzyFilterAndSort } from '@/utils/fuzzySearch';
import PortalAccountModal from '@/modules/customer-portal/components/PortalAccountModal';

export default function CustomerPortalAccountsPage() {
  const queryClient = useQueryClient();
  const [accountSearch, setAccountSearch] = useState('');
  const [copiedId, setCopiedId] = useState('');
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [editingAccountRow, setEditingAccountRow] = useState(null);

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

  const filteredAccounts = useMemo(() => {
    if (!accountSearch.trim()) return accounts;
    return fuzzyFilterAndSort(accounts, accountSearch, (a) => [
      a.name,
      a.phone,
      a.email,
      a.portalAccount?.username
    ]);
  }, [accounts, accountSearch]);

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ['cp-admin-accounts'] });
    queryClient.invalidateQueries({ queryKey: ['cp-admin-orders'] });
    queryClient.invalidateQueries({ queryKey: ['cp-pending-alerts'] });
  };

  const saveAccountMut = useMutation({
    mutationFn: (payload) => api.post('/customer-portal/admin/accounts', payload),
    onSuccess: (res) => {
      invalidateAll();
      setAccountModalOpen(false);
      setEditingAccountRow(null);
      const data = res.data;
      Swal.fire({
        icon: 'success',
        title: 'Customer Portal Access Ready',
        html: `<div style="text-align:left;font-size:12px;line-height:1.5">
          <p><strong>Customer:</strong> ${data.customerName}</p>
          <p><strong>Username:</strong> <code>${data.username}</code></p>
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
    navigator.clipboard.writeText(text);
    setCopiedId(key);
    setTimeout(() => setCopiedId(''), 1800);
  };

  const openAccountModal = (existingAccountRow = null) => {
    setEditingAccountRow(existingAccountRow);
    setAccountModalOpen(true);
  };

  const activePortalCount = accounts.filter((a) => a.portalAccount?.isActive).length;
  const totalPortalCount = accounts.filter((a) => a.portalAccount).length;

  return (
    <div className="w-full max-w-full overflow-x-hidden px-3 sm:px-5 py-3 space-y-3.5 text-xs">
      <DashboardBackButton />

      {/* Standalone Page Header (ready to customize once target header design is provided) */}
      <div className="rounded-2xl border border-indigo-200/80 dark:border-indigo-900/60 bg-gradient-to-r from-[#f3f5ff] via-[#f6f7ff] to-[#eef1ff] dark:from-slate-900 dark:via-slate-900 dark:to-indigo-950/40 px-4 py-4 sm:px-6 sm:py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-3.5 shadow-[0_1px_2px_rgba(79,70,229,0.06)]">
        <div className="min-w-0">
          <h1 className="text-lg sm:text-[22px] font-black text-slate-900 dark:text-white tracking-tight leading-tight">
            Customer Logins &amp; Links
          </h1>
          <p className="text-[12.5px] sm:text-[13px] text-slate-500 dark:text-slate-400 mt-1">
            {totalPortalCount} of {accounts.length} customers have portal access ({activePortalCount} active)
          </p>
        </div>

        <div className="flex items-center flex-wrap gap-2 shrink-0">
          <Button
            size="sm"
            variant="outline"
            onClick={() => window.open('/customer-portal/login', '_blank')}
            className="h-9 px-3.5 rounded-lg text-[12px] font-semibold bg-white dark:bg-slate-950 border-slate-300/90 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Open Customer Storefront
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => refetchAccounts()}
            className="h-9 px-3.5 rounded-lg text-[12px] font-semibold bg-white dark:bg-slate-950 border-slate-300/90 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${accountsFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            size="sm"
            onClick={() => openAccountModal(null)}
            className="h-9 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[12px] font-semibold shadow-xs cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 mr-1.5" />
            New Customer &amp; Portal Login
          </Button>
        </div>
      </div>

      {/* Customer Credentials & Auto-Login Links Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 rounded-2xl shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden">
        <div className="p-3.5 sm:px-4 sm:py-3.5 border-b border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
            <Input
              value={accountSearch}
              onChange={(e) => setAccountSearch(e.target.value)}
              placeholder="Search customer name, phone, email, username..."
              className="h-9 pl-8.5 text-[12.5px] rounded-lg border-slate-200/90 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>

          <div className="text-[11.5px] text-slate-500 dark:text-slate-400 shrink-0">
            Showing <strong className="text-slate-800 dark:text-slate-200">{filteredAccounts.length}</strong> of {accounts.length} customers
          </div>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {accountsLoading ? (
            <div className="p-10 text-center text-slate-400 text-xs">Loading customers...</div>
          ) : filteredAccounts.length === 0 ? (
            <div className="p-12 text-center text-slate-400">
              <Users className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="font-bold text-slate-700 dark:text-slate-200 text-sm">No customers match your search</p>
              <p className="text-xs mt-1">Clear your search or add a new customer portal login.</p>
            </div>
          ) : (
            filteredAccounts.map((acc) => {
              const hasPortal = Boolean(acc.portalAccount);
              return (
                <div
                  key={acc.customerId}
                  className="p-3.5 sm:px-4 flex flex-col md:flex-row md:items-center justify-between gap-2.5 hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-slate-900 dark:text-white text-[13px]">
                        {acc.name}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                        {acc.customerType}
                      </span>
                      {hasPortal ? (
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                            acc.portalAccount.isActive
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800'
                              : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800'
                          }`}
                        >
                          {acc.portalAccount.isActive ? 'Portal Active' : 'Disabled'}
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800">
                          No Portal Login Yet
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center flex-wrap gap-x-3 gap-y-0.5">
                      {acc.phone && <span>📞 {acc.phone}</span>}
                      {acc.email && <span>✉️ {acc.email}</span>}
                      {hasPortal && (
                        <span className="font-mono text-indigo-600 dark:text-indigo-400 font-bold">
                          User: {acc.portalAccount.username}
                        </span>
                      )}
                      <span>Portal Orders: {acc.portalOrdersCount}</span>
                    </div>
                    {hasPortal && (
                      <div className="text-[10.5px] font-mono text-slate-400 truncate max-w-xl" title={acc.portalAccount.loginUrl}>
                        🔗 {acc.portalAccount.loginUrl}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center flex-wrap gap-1.5 shrink-0">
                    {hasPortal && (
                      <>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => handleCopy(acc.portalAccount.loginUrl, `url-${acc.customerId}`)}
                          className="h-8 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                        >
                          {copiedId === `url-${acc.customerId}` ? (
                            <Check className="w-3 h-3 text-emerald-600 mr-1" />
                          ) : (
                            <LinkIcon className="w-3 h-3 mr-1" />
                          )}
                          {copiedId === `url-${acc.customerId}` ? 'Link Copied' : 'Copy Auto-Link'}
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
                          className="h-8 px-2.5 rounded-lg text-[11px] font-semibold border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/40 cursor-pointer"
                        >
                          {copiedId === `invite-${acc.customerId}` ? (
                            <Check className="w-3 h-3 mr-1" />
                          ) : (
                            <Copy className="w-3 h-3 mr-1" />
                          )}
                          {copiedId === `invite-${acc.customerId}` ? 'Invite Copied' : 'Copy Invite Msg'}
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={toggleAccountMut.isPending}
                          onClick={() =>
                            toggleAccountMut.mutate({ id: acc.portalAccount.id, regenerateLink: false })
                          }
                          className="h-8 px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer"
                        >
                          {acc.portalAccount.isActive ? 'Disable' : 'Enable'}
                        </Button>
                      </>
                    )}
                    <Button
                      size="sm"
                      onClick={() => openAccountModal(acc)}
                      className="h-8 px-3 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer"
                    >
                      <Key className="w-3 h-3 mr-1" />
                      {hasPortal ? 'Edit Credentials' : 'Create Login & Link'}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Shared Create / Edit Portal Account Modal */}
      <PortalAccountModal
        open={accountModalOpen}
        existingAccountRow={editingAccountRow}
        accounts={accounts}
        isSaving={saveAccountMut.isPending}
        onClose={() => {
          setAccountModalOpen(false);
          setEditingAccountRow(null);
        }}
        onSave={(payload) => saveAccountMut.mutate(payload)}
      />
    </div>
  );
}
