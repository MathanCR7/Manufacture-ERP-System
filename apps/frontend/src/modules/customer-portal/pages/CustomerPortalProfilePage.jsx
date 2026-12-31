import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PORTAL_BRAND_NAME } from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Customer Account Profile Page (/customer-portal/profile).
 */
export default function CustomerPortalProfilePage() {
  const {
    account,
    customer,
    customerInitials,
    myOrders,
    setLogoutConfirmOpen
  } = useCustomerPortal();

  return (
    <div className="flex-1 w-full max-w-3xl">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 overflow-hidden shadow-2xs">
        <div className="px-4 py-3 bg-gradient-to-r from-indigo-50 via-violet-50/70 to-emerald-50/60 dark:from-indigo-950/40 dark:via-slate-900 dark:to-emerald-950/25 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-400 to-orange-400 text-slate-900 font-black text-sm flex items-center justify-center shrink-0 shadow-xs">
              {customerInitials}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white truncate leading-tight">
                {customer?.name || 'Customer'}
              </h2>
              <p className="text-[10.5px] text-slate-500 truncate mt-0.5">
                @{account?.username || 'account'} • {PORTAL_BRAND_NAME}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            onClick={() => setLogoutConfirmOpen(true)}
            className="h-7.5 px-3 rounded-lg bg-[#D9536F] hover:bg-[#BE3E59] text-white text-[10.5px] font-bold cursor-pointer"
          >
            <LogOut className="w-3 h-3 mr-1" /> Logout
          </Button>
        </div>
        <div className="p-3 sm:p-3.5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[11px]">
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
            <span className="text-[9px] text-slate-400 block uppercase font-bold tracking-wider">Phone</span>
            <strong className="text-slate-900 dark:text-slate-100 mt-0.5 block truncate">{customer?.phone || '—'}</strong>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
            <span className="text-[9px] text-slate-400 block uppercase font-bold tracking-wider">Email</span>
            <strong className="text-slate-900 dark:text-slate-100 mt-0.5 block truncate">{customer?.email || '—'}</strong>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
            <span className="text-[9px] text-slate-400 block uppercase font-bold tracking-wider">GSTIN</span>
            <strong className="font-mono text-slate-900 dark:text-slate-100 mt-0.5 block truncate">{customer?.gstin || '—'}</strong>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800">
            <span className="text-[9px] text-slate-400 block uppercase font-bold tracking-wider">
              Orders Placed
            </span>
            <strong className="font-mono text-indigo-600 dark:text-indigo-400 mt-0.5 block">{myOrders.length}</strong>
          </div>
        </div>
      </div>
    </div>
  );
}
