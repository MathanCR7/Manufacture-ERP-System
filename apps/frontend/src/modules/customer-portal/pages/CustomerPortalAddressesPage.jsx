import { MapPin, Building2 } from 'lucide-react';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Delivery & Billing Addresses Page (/customer-portal/addresses).
 */
export default function CustomerPortalAddressesPage() {
  const {
    customer,
    deliveryAddress,
    setDeliveryAddress,
    billToAddress,
    setBillToAddress
  } = useCustomerPortal();

  return (
    <div className="flex-1 w-full grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-2xs space-y-2.5">
        <div className="flex items-center gap-2 text-[#2F588C] dark:text-sky-400 font-extrabold text-sm">
          <MapPin className="w-4 h-4" /> Default Ship-To Address
        </div>
        <textarea
          value={deliveryAddress}
          onChange={(e) => setDeliveryAddress(e.target.value)}
          rows={3}
          className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs outline-none focus:ring-2 focus:ring-[#35639B]/30"
          placeholder="Enter shipping address for new orders"
        />
        <p className="text-[10.5px] text-slate-500">
          Used automatically in your Cart when placing a new Sales Order or Quotation Request.
        </p>
      </div>

      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 p-5 shadow-2xs space-y-2.5">
        <div className="flex items-center gap-2 text-[#2F588C] dark:text-sky-400 font-extrabold text-sm">
          <Building2 className="w-4 h-4" /> Registered Bill-To Address
        </div>
        <textarea
          value={billToAddress}
          onChange={(e) => setBillToAddress(e.target.value)}
          rows={3}
          className="w-full p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs outline-none focus:ring-2 focus:ring-[#35639B]/30"
          placeholder="Billing address"
        />
        <p className="text-[10.5px] text-slate-500">
          GSTIN:{' '}
          <strong className="font-mono text-slate-700 dark:text-slate-200">
            {customer?.gstin || 'Not provided'}
          </strong>
        </p>
      </div>
    </div>
  );
}
