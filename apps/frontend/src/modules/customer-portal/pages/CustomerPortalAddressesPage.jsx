import { MapPin, Building2, Lock, Phone, Mail, HelpCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PORTAL_BRAND_NAME } from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Read-Only Delivery & Billing Addresses Page (/customer-portal/addresses).
 * Addresses cannot be edited by customers — only by the HORECA ERP Administrator.
 */
export default function CustomerPortalAddressesPage() {
  const { customer, deliveryAddress, billToAddress, navigateToView } = useCustomerPortal();

  return (
    <div className="flex-1 w-full max-w-4xl space-y-4">
      {/* Admin-Managed Lock Banner */}
      <div className="p-3.5 rounded-2xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
            <Lock className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-xs sm:text-sm font-extrabold text-amber-950 dark:text-amber-100">
              Addresses Are Read-Only
            </h2>
            <p className="text-[11px] text-amber-800/90 dark:text-amber-200/90 mt-0.5 leading-snug">
              Delivery and billing addresses are maintained exclusively by the{' '}
              <strong>{PORTAL_BRAND_NAME} ERP Administrator</strong>. Contact support to request any address update.
            </p>
          </div>
        </div>
        <Button
          size="sm"
          variant="outline"
          onClick={() => navigateToView('help')}
          className="h-8 px-3 rounded-lg text-[11px] font-bold border-amber-300 dark:border-amber-700 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50 cursor-pointer shrink-0"
        >
          <HelpCircle className="w-3.5 h-3.5 mr-1.5" />
          Request Update
        </Button>
      </div>

      {/* Read-Only Address Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-extrabold text-sm">
              <MapPin className="w-4 h-4" />
              <span>Registered Ship-To Address</span>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
              <Lock className="w-2.5 h-2.5" /> Locked
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200 leading-relaxed min-h-[76px] whitespace-pre-line">
            {deliveryAddress || 'No shipping address on file. Please contact your HORECA administrator.'}
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
            {customer?.phone && (
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3 h-3 text-slate-400" />
                {customer.phone}
              </span>
            )}
            {customer?.email && (
              <span className="inline-flex items-center gap-1">
                <Mail className="w-3 h-3 text-slate-400" />
                {customer.email}
              </span>
            )}
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 font-extrabold text-sm">
              <Building2 className="w-4 h-4" />
              <span>Registered Bill-To Address</span>
            </div>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
              <Lock className="w-2.5 h-2.5" /> Locked
            </span>
          </div>
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-200 leading-relaxed min-h-[76px] whitespace-pre-line">
            {billToAddress || 'No billing address on file. Please contact your HORECA administrator.'}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
            <span>
              GSTIN:{' '}
              <strong className="font-mono text-slate-800 dark:text-slate-200">
                {customer?.gstin || 'Not provided'}
              </strong>
            </span>
            <span>
              Account Type:{' '}
              <strong className="text-indigo-600 dark:text-indigo-400">
                {customer?.customerType || 'B2B'}
              </strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
