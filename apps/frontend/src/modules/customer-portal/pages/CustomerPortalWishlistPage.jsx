import { motion } from 'framer-motion';
import { Heart, ShoppingCart, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  fmtCompactINR,
  getCategoryTheme,
  getMinOrderQty,
  getMoqPill
} from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Per-User Database Wishlist Page (/customer-portal/wishlist).
 */
export default function CustomerPortalWishlistPage() {
  const {
    account,
    wishlistItems,
    wishlistLoading,
    handleMoveToCart,
    handleMoveAllWishlistToCart,
    removeWishlistMut,
    navigateToView
  } = useCustomerPortal();

  return (
    <div className="flex-1 w-full space-y-2.5">
      <div className="p-2.5 sm:p-3 rounded-xl bg-gradient-to-r from-rose-50 via-pink-50 to-emerald-50 dark:from-rose-950/35 dark:via-slate-900 dark:to-emerald-950/30 border border-rose-200/80 dark:border-rose-900/60 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="w-7.5 h-7.5 rounded-lg bg-rose-500 text-white flex items-center justify-center shrink-0 shadow-xs">
            <Heart className="w-3.5 h-3.5 fill-white" />
          </div>
          <div>
            <h2 className="text-[12px] sm:text-[13px] font-black text-slate-900 dark:text-white leading-tight">
              My Saved Wishlist ({wishlistItems.length})
            </h2>
            <p className="text-[9.5px] text-slate-600 dark:text-slate-400">
              Private to your account (@{account?.username}) — saved securely in the database
            </p>
          </div>
        </div>
        {wishlistItems.length > 0 && (
          <Button
            size="sm"
            onClick={handleMoveAllWishlistToCart}
            className="h-7.5 px-3 rounded-lg bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600 text-white text-[10.5px] font-bold cursor-pointer"
          >
            <ShoppingCart className="w-3 h-3 mr-1" /> Move All to Cart
          </Button>
        )}
      </div>

      {wishlistLoading ? (
        <div className="p-8 text-center text-slate-400 text-xs">Loading your wishlist...</div>
      ) : wishlistItems.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 text-center space-y-2">
          <div className="w-10 h-10 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-400 flex items-center justify-center mx-auto">
            <Heart className="w-5 h-5" />
          </div>
          <p className="font-bold text-[11.5px] text-slate-700 dark:text-slate-200">
            No favorite items saved yet
          </p>
          <p className="text-[10px] text-slate-500">
            Tap the heart icon on any product to save it for quick re-ordering.
          </p>
          <Button
            size="sm"
            onClick={() => navigateToView('catalog')}
            className="h-7.5 text-[10.5px] rounded-lg bg-[#064635] hover:bg-[#0B5D47] text-white cursor-pointer"
          >
            Browse Products
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-2">
          {wishlistItems.map((item) => {
            const moq = getMinOrderQty(item);
            const moqPill = getMoqPill(moq, item.uomName || 'pcs');
            const catTheme = getCategoryTheme(item.categoryName || item.code);
            return (
              <motion.div
                key={item.productId}
                layout
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                className={`bg-white dark:bg-slate-900 border border-t-[3px] ${catTheme.topBorder} border-rose-200/70 dark:border-rose-900/50 rounded-xl p-2.5 flex flex-col justify-between gap-2 shadow-2xs hover:shadow-md transition-shadow`}
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-[9px] font-bold text-slate-400">
                      {item.code}
                    </span>
                    <span className={`text-[8.5px] font-bold px-1.5 py-0.5 rounded-full border ${moqPill.cls}`}>
                      {moqPill.text}
                    </span>
                  </div>
                  <h3 className="font-extrabold text-[11px] text-slate-900 dark:text-white leading-snug line-clamp-2">
                    {item.name}
                  </h3>
                  <p className={`text-[9px] font-semibold truncate ${catTheme.text}`}>
                    {item.subcategoryName || item.categoryName}
                  </p>
                  <div className="pt-0.5 flex items-baseline gap-1">
                    <span className="text-[13px] font-black font-mono text-slate-900 dark:text-white">
                      {fmtCompactINR(item.salePrice)}
                    </span>
                    <span className="text-[9px] text-slate-400">/{item.uomName}</span>
                    <span className="text-[8.5px] font-mono text-emerald-700 dark:text-emerald-400 ml-1">
                      +{item.gstRate}% GST
                    </span>
                  </div>
                </div>

                <div className="flex items-center gap-1 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                  <motion.button
                    whileTap={{ scale: 0.93 }}
                    type="button"
                    onClick={(e) => handleMoveToCart(item, e)}
                    className="flex-1 h-7 rounded-lg bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <ShoppingCart className="w-3 h-3" /> Move to Cart
                  </motion.button>
                  <button
                    type="button"
                    onClick={() => removeWishlistMut.mutate(item.productId)}
                    className="w-7 h-7 rounded-lg border border-rose-200 dark:border-rose-800 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center justify-center cursor-pointer"
                    title="Remove from Wishlist"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
