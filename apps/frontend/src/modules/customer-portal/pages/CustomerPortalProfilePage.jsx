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
    <div className="flex-1 w-full max-w-2xl">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-2xs space-y-4">
        <div className="flex items-center gap-3.5 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="w-12 h-12 rounded-2xl bg-amber-400 text-slate-900 font-black text-base flex items-center justify-center shrink-0">
            {customerInitials}
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              {customer?.name || 'Customer'}
            </h2>
            <p className="text-xs text-slate-500">
              @{account?.username || 'account'} • {PORTAL_BRAND_NAME}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
            <span className="text-[10px] text-slate-400 block uppercase font-bold">Phone</span>
            <strong>{customer?.phone || '—'}</strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
            <span className="text-[10px] text-slate-400 block uppercase font-bold">Email</span>
            <strong>{customer?.email || '—'}</strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
            <span className="text-[10px] text-slate-400 block uppercase font-bold">GSTIN</span>
            <strong className="font-mono">{customer?.gstin || '—'}</strong>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950">
            <span className="text-[10px] text-slate-400 block uppercase font-bold">
              Orders Placed
            </span>
            <strong className="font-mono">{myOrders.length}</strong>
          </div>
        </div>
        <div className="flex justify-end pt-1">
          <Button
            size="sm"
            onClick={() => setLogoutConfirmOpen(true)}
            className="bg-[#D9536F] hover:bg-[#BE3E59] text-white font-bold cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 mr-1.5" /> Logout
          </Button>
        </div>
      </div>
    </div>
  );
}
