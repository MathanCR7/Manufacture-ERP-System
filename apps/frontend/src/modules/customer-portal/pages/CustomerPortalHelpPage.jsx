import { HelpCircle, Phone, Mail } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PORTAL_BRAND_NAME } from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Seller Help & Support Page (/customer-portal/help).
 */
export default function CustomerPortalHelpPage() {
  const { company, navigateToView } = useCustomerPortal();

  return (
    <div className="flex-1 w-full max-w-3xl">
      <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200/80 dark:border-slate-800 border-t-[3px] border-t-[#325A8B] p-3 sm:p-4 shadow-2xs space-y-3">
        <div className="flex items-center gap-2 text-[#2F588C] dark:text-sky-400 font-extrabold text-[13px]">
          <div className="w-7.5 h-7.5 rounded-lg bg-[#E8F0FA] dark:bg-sky-950/60 flex items-center justify-center shrink-0">
            <HelpCircle className="w-4 h-4" />
          </div>
          <span>Seller Contact &amp; Support</span>
        </div>
        <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
          Need help with pricing, delivery dates, dispatch lots, or invoices? Contact{' '}
          <strong>{PORTAL_BRAND_NAME} sales team</strong> directly:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <Phone className="w-3.5 h-3.5 text-[#2F588C] dark:text-sky-400 shrink-0" />
            <div className="min-w-0">
              <span className="text-[9px] text-slate-400 block font-bold uppercase tracking-wider">Phone</span>
              <strong className="truncate block">{company?.phone || 'Contact your sales representative'}</strong>
            </div>
          </div>
          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <Mail className="w-3.5 h-3.5 text-[#2F588C] dark:text-sky-400 shrink-0" />
            <div className="min-w-0">
              <span className="text-[9px] text-slate-400 block font-bold uppercase tracking-wider">Email</span>
              <strong className="truncate block">{company?.email || 'Available via your ERP contact'}</strong>
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 pt-0.5">
          <Button
            size="sm"
            onClick={() => navigateToView('orders')}
            className="h-7.5 px-3 rounded-lg bg-[#325A8B] hover:bg-[#274870] text-white text-[10.5px] font-bold cursor-pointer"
          >
            View My Orders
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigateToView('add_order')}
            className="h-7.5 px-3 rounded-lg text-[10.5px] cursor-pointer"
          >
            Place New Order
          </Button>
        </div>
      </div>
    </div>
  );
}
