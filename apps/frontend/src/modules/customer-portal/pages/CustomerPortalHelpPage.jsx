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
    <div className="flex-1 w-full max-w-2xl">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-2xs space-y-4">
        <div className="flex items-center gap-2 text-[#2F588C] dark:text-sky-400 font-extrabold text-sm">
          <HelpCircle className="w-5 h-5" /> Seller Contact &amp; Support
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          Need help with pricing, delivery dates, dispatch lots, or invoices? Contact{' '}
          <strong>{PORTAL_BRAND_NAME} sales team</strong> directly:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 flex items-center gap-2.5">
            <Phone className="w-4 h-4 text-[#2F588C] dark:text-sky-400 shrink-0" />
            <div>
              <span className="text-[10px] text-slate-400 block font-bold uppercase">Phone</span>
              <strong>{company?.phone || 'Contact your sales representative'}</strong>
            </div>
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 flex items-center gap-2.5">
            <Mail className="w-4 h-4 text-[#2F588C] dark:text-sky-400 shrink-0" />
            <div>
              <span className="text-[10px] text-slate-400 block font-bold uppercase">Email</span>
              <strong>{company?.email || 'Available via your ERP contact'}</strong>
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() => navigateToView('orders')}
            className="bg-[#325A8B] text-white font-bold cursor-pointer"
          >
            View My Orders
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigateToView('add_order')}
            className="cursor-pointer"
          >
            Place New Order
          </Button>
        </div>
      </div>
    </div>
  );
}
