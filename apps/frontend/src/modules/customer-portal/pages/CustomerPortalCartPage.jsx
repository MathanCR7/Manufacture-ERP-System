import { Plus, ListOrdered } from 'lucide-react';
import { Button } from '@/components/ui/button';
import CustomerPortalCartPanel from '../components/CustomerPortalCartPanel';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Dedicated Cart route (/customer-portal/cart) reusing CustomerPortalCartPanel.
 */
export default function CustomerPortalCartPage() {
  const { navigateToView, liveCart, cartTotals } = useCustomerPortal();

  return (
    <div className="flex-1 w-full max-w-3xl space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-xs text-slate-600 dark:text-slate-300">
          Review <strong>{liveCart.length}</strong> product line(s) ({cartTotals.count} total units) before submitting your Sales Order or Quotation Request.
        </p>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigateToView('add_order')}
            className="h-8 text-[11px] font-bold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 mr-1" /> Add More Items
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => navigateToView('orders')}
            className="h-8 text-[11px] font-bold cursor-pointer"
          >
            <ListOrdered className="w-3.5 h-3.5 mr-1" /> My Orders
          </Button>
        </div>
      </div>

      <CustomerPortalCartPanel variant="page" />
    </div>
  );
}
