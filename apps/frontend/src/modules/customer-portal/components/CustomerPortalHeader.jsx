import { useState, useRef, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search,
  Bell,
  Sun,
  Moon,
  LogOut,
  Plus,
  ShoppingCart,
  Menu,
  X,
  CheckCircle2,
  Package,
  Heart,
  ChevronRight
} from 'lucide-react';
import {
  ORDER_STATUS_META,
  fmtINR,
  fmtCompactINR,
  getMinOrderQty
} from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Reusable rounded gradient hero header shared across EVERY page in the Customer Store Panel.
 * Contains ONLY the Universal Search bar (strictly scoped to the logged-in customer's own data),
 * notifications bell, Light/Dark segmented pill, customer profile pill, Logout pill,
 * page greeting row, + Add Order pill, and Cart ₹X pill with 3-second popup gated on !isCartOpenOnScreen.
 */
export default function CustomerPortalHeader() {
  const {
    account,
    customer,
    company,
    customerInitials,
    theme,
    setTheme,
    toggleTheme,
    pageMeta,
    myOrders,
    searchTerm,
    setSearchTerm,
    universalResults,
    setCategoryId,
    setSubcategoryId,
    setMobileSidebarOpen,
    setLogoutConfirmOpen,
    customerNotifications,
    pendingActionCount,
    cartTotals,
    headerCartRef,
    handleHeaderCartClick,
    cartPopupVisible,
    setCartPopupVisible,
    popupCartItems,
    popupSeq,
    isCartOpenOnScreen,
    navigateToView,
    handleSelectOrder
  } = useCustomerPortal();

  const [universalSearchOpen, setUniversalSearchOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const universalSearchRef = useRef(null);
  const bellRef = useRef(null);

  useEffect(() => {
    const onOutsideClick = (ev) => {
      if (universalSearchRef.current && !universalSearchRef.current.contains(ev.target)) {
        setUniversalSearchOpen(false);
      }
      if (bellRef.current && !bellRef.current.contains(ev.target)) {
        setBellOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutsideClick);
    return () => document.removeEventListener('mousedown', onOutsideClick);
  }, []);

  const todayFormatted = useMemo(
    () =>
      new Date().toLocaleDateString('en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric'
      }),
    []
  );

  const hasSearchHits =
    universalResults.orders.length > 0 ||
    universalResults.products.length > 0 ||
    universalResults.wishlist.length > 0;

  return (
    <header className="relative z-30 rounded-2xl bg-gradient-to-r from-[#3863A0] via-[#6779A5] to-[#C87A8F] dark:from-[#1A355B] dark:via-[#2F335D] dark:to-[#5C2D49] text-white px-3.5 sm:px-5 py-3.5 shadow-sm space-y-3">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(true)}
          className="lg:hidden w-9 h-9 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center shrink-0 cursor-pointer"
          aria-label="Open menu"
        >
          <Menu className="w-4 h-4" />
        </button>

        {/* UNIVERSAL SEARCH BAR ONLY (scoped strictly to THIS customer's own data) */}
        <div ref={universalSearchRef} className="relative flex-1 min-w-[180px] max-w-[640px]">
          <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="text"
            value={searchTerm}
            onFocus={() => setUniversalSearchOpen(true)}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setUniversalSearchOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setUniversalSearchOpen(false);
            }}
            placeholder="Search products, orders, invoices..."
            aria-label="Universal search across your products, orders, invoices, and wishlist"
            className="w-full h-9.5 pl-10 pr-8 rounded-full bg-white text-slate-800 placeholder:text-slate-400 text-[12.5px] font-medium shadow-xs outline-none focus:ring-2 focus:ring-white/60"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setUniversalSearchOpen(false);
              }}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Grouped Universal Search Dropdown */}
          <AnimatePresence>
            {universalSearchOpen && searchTerm.trim().length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.14 }}
                className="absolute left-0 right-0 mt-2 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden z-[90] max-h-[400px] overflow-y-auto"
              >
                {!hasSearchHits ? (
                  <div className="p-4 text-center text-xs text-slate-500">
                    No matching orders, invoices, wishlist items, or products found for &ldquo;{searchTerm}&rdquo;.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {universalResults.orders.length > 0 && (
                      <div className="p-2">
                        <div className="px-2 py-1 text-[9.5px] font-black uppercase tracking-wider text-slate-400">
                          Your Orders &amp; Invoices ({universalResults.orders.length})
                        </div>
                        {universalResults.orders.map((ord) => (
                          <button
                            key={ord.id}
                            type="button"
                            onClick={() => {
                              setUniversalSearchOpen(false);
                              handleSelectOrder(ord);
                            }}
                            className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="font-mono font-bold text-xs text-[#2F588C] dark:text-sky-400 truncate">
                                {ord.orderNumber}
                                <span className="ml-1.5 font-sans text-[10px] font-semibold text-slate-500">
                                  {ord.source === 'ERP' ? `ERP ${ord.erpDocumentType}` : 'Store Order'}
                                </span>
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                {ORDER_STATUS_META[ord.status]?.label || ord.status} • {ord.paymentStatus}
                              </div>
                            </div>
                            <span className="font-mono font-bold text-xs shrink-0">
                              {fmtINR(ord.grandTotal)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {universalResults.products.length > 0 && (
                      <div className="p-2">
                        <div className="px-2 py-1 text-[9.5px] font-black uppercase tracking-wider text-slate-400">
                          Products ({universalResults.products.length})
                        </div>
                        {universalResults.products.map((prod) => (
                          <button
                            key={prod.id}
                            type="button"
                            onClick={() => {
                              setUniversalSearchOpen(false);
                              setCategoryId('ALL');
                              setSubcategoryId('ALL');
                              navigateToView('catalog');
                            }}
                            className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-xs truncate">{prod.name}</div>
                              <div className="text-[10px] text-slate-500 font-mono truncate">
                                {prod.code} • {prod.categoryName} • Min. {getMinOrderQty(prod)} {prod.uomName}
                              </div>
                            </div>
                            <span className="font-mono font-bold text-xs text-emerald-700 dark:text-emerald-400 shrink-0">
                              {fmtCompactINR(prod.salePrice)}/{prod.uomName}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {universalResults.wishlist.length > 0 && (
                      <div className="p-2">
                        <div className="px-2 py-1 text-[9.5px] font-black uppercase tracking-wider text-rose-400 flex items-center gap-1">
                          <Heart className="w-3 h-3 fill-rose-400" />
                          Your Wishlist ({universalResults.wishlist.length})
                        </div>
                        {universalResults.wishlist.map((w) => (
                          <button
                            key={w.productId || w.id}
                            type="button"
                            onClick={() => {
                              setUniversalSearchOpen(false);
                              navigateToView('wishlist');
                            }}
                            className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-left cursor-pointer"
                          >
                            <div className="min-w-0">
                              <div className="font-bold text-xs truncate">{w.name}</div>
                              <div className="text-[10px] text-slate-500 font-mono truncate">
                                {w.code} • {w.categoryName}
                              </div>
                            </div>
                            <span className="font-mono font-bold text-xs text-rose-600 dark:text-rose-400 shrink-0">
                              {fmtCompactINR(w.salePrice)}/{w.uomName}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        {/* Right Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 ml-auto shrink-0">
          {/* Notification Bell */}
          <div ref={bellRef} className="relative">
            <button
              type="button"
              onClick={() => setBellOpen((v) => !v)}
              className="h-9 px-2.5 rounded-full bg-white/20 hover:bg-white/30 text-white inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              title="Notifications"
              aria-label="Order notifications"
            >
              <Bell className="w-4 h-4" />
              <span className="min-w-[19px] h-[19px] px-1 rounded-full bg-amber-400 text-slate-900 font-mono font-black text-[10px] inline-flex items-center justify-center">
                {customerNotifications.length || pendingActionCount}
              </span>
            </button>
            <AnimatePresence>
              {bellOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 4 }}
                  className="absolute right-0 mt-2 w-[290px] sm:w-[320px] rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden z-[90]"
                >
                  <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
                    <span className="text-xs font-extrabold">Your Notifications</span>
                    <button
                      type="button"
                      onClick={() => setBellOpen(false)}
                      className="p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="max-h-[260px] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                    {customerNotifications.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-400">No pending alerts</div>
                    ) : (
                      customerNotifications.slice(0, 8).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            setBellOpen(false);
                            handleSelectOrder(n.order);
                          }}
                          className="w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-start gap-2.5 text-[11px] cursor-pointer"
                        >
                          <span
                            className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                              n.tone === 'rose'
                                ? 'bg-rose-500'
                                : n.tone === 'emerald'
                                  ? 'bg-emerald-500'
                                  : 'bg-[#35639B]'
                            }`}
                          />
                          <span>{n.text}</span>
                        </button>
                      ))
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Segmented Light / Dark Theme Pill */}
          <div className="hidden sm:inline-flex items-center p-0.5 rounded-full bg-white/20 backdrop-blur-xs">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`h-7.5 px-2.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                theme === 'light'
                  ? 'bg-white text-[#2F588C] shadow-xs'
                  : 'text-white/85 hover:text-white'
              }`}
            >
              <Sun className="w-3 h-3" />
              <span>Light</span>
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`h-7.5 px-2.5 rounded-full text-[11px] font-bold inline-flex items-center gap-1 transition-all cursor-pointer ${
                theme === 'dark'
                  ? 'bg-white text-[#1E3A5F] shadow-xs'
                  : 'text-white/85 hover:text-white'
              }`}
            >
              <Moon className="w-3 h-3" />
              <span>Dark</span>
            </button>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="sm:hidden w-9 h-9 rounded-full bg-white/20 text-white flex items-center justify-center cursor-pointer"
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-300" /> : <Moon className="w-4 h-4" />}
          </button>

          {/* Customer Profile Pill */}
          <button
            type="button"
            onClick={() => navigateToView('profile')}
            className="hidden md:inline-flex h-9 pl-1 pr-3 rounded-full bg-white/20 hover:bg-white/30 text-white items-center gap-2 text-[11.5px] font-bold cursor-pointer transition-colors max-w-[180px]"
            title="My Profile"
          >
            <span className="w-7 h-7 rounded-full bg-amber-400 text-slate-900 font-black text-[10.5px] flex items-center justify-center shrink-0">
              {customerInitials}
            </span>
            <span className="truncate">{customer?.name || account?.username}</span>
          </button>

          {/* Logout Pill */}
          <motion.button
            whileTap={{ scale: 0.94 }}
            type="button"
            onClick={() => setLogoutConfirmOpen(true)}
            className="h-9 px-3.5 rounded-full bg-[#D9536F] hover:bg-[#BE3E59] text-white inline-flex items-center gap-1.5 text-[11.5px] font-bold cursor-pointer shadow-xs transition-colors"
            title="Sign Out"
          >
            <span className="hidden sm:inline">Logout</span>
            <LogOut className="w-3.5 h-3.5 sm:hidden" />
          </motion.button>
        </div>
      </div>

      {/* Sub-Hero Greeting & Quick Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pt-0.5">
        <div className="min-w-0 leading-tight">
          <h1 className="text-[17px] sm:text-[21px] font-extrabold tracking-tight truncate">
            {pageMeta.isDashboard
              ? `Welcome back, ${customer?.name || 'Customer'}`
              : pageMeta.title}
          </h1>
          <p className="text-[11px] sm:text-[11.5px] text-white/85 mt-0.5 truncate">
            {pageMeta.isDashboard
              ? `${todayFormatted}. You have ${myOrders.length} orders.`
              : `${company?.companyName || 'Storefront'} • ${customer?.name || ''}${
                  account?.username ? ` (@${account.username})` : ''
                }`}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {pageMeta.id !== 'add_order' && (
            <button
              type="button"
              onClick={() => navigateToView('add_order')}
              className="h-9 px-3.5 rounded-full bg-white text-[#2C5282] hover:bg-slate-50 text-[11.5px] font-extrabold inline-flex items-center gap-1.5 shadow-xs cursor-pointer transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Order</span>
            </button>
          )}

          {/* Cart Anchor Pill + 3-second Popup (ONLY when Cart is collapsed/closed) */}
          <div className="relative">
            <motion.button
              ref={headerCartRef}
              type="button"
              onClick={handleHeaderCartClick}
              key={`hdr-cart-${cartTotals.count}`}
              animate={cartTotals.count > 0 ? { scale: [1, 1.05, 1] } : {}}
              transition={{ duration: 0.22 }}
              className="h-9 px-3.5 rounded-full bg-white/20 hover:bg-white/30 border border-white/30 text-white text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
              title="Open / Toggle Order Cart"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>Cart</span>
              <span className="font-mono font-extrabold">
                {fmtCompactINR(cartTotals.estimatedTotal)}
              </span>
              {cartTotals.count > 0 && (
                <span className="min-w-[19px] h-[19px] px-1 rounded-full bg-amber-400 text-slate-900 font-mono font-black text-[9.5px] inline-flex items-center justify-center">
                  {cartTotals.count}
                </span>
              )}
            </motion.button>

            <AnimatePresence>
              {cartPopupVisible && popupCartItems.length > 0 && !isCartOpenOnScreen && (
                <motion.div
                  key={`popup-${popupSeq}`}
                  initial={{ opacity: 0, y: -8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -6, scale: 0.96 }}
                  transition={{ duration: 0.2 }}
                  className="absolute right-0 mt-2 w-[300px] sm:w-[320px] rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 shadow-2xl overflow-hidden z-[95] text-slate-900 dark:text-white"
                >
                  <div className="px-3 py-2 bg-emerald-50/90 dark:bg-emerald-950/60 border-b border-emerald-100 dark:border-emerald-900 flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      Added to Cart
                    </span>
                    <button
                      type="button"
                      onClick={() => setCartPopupVisible(false)}
                      className="p-0.5 rounded hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-slate-500 cursor-pointer"
                      aria-label="Close popup"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[240px] overflow-y-auto">
                    {popupCartItems.map((it) => (
                      <div key={it.productId} className="px-3 py-2 flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-100 dark:border-emerald-900 flex items-center justify-center shrink-0 overflow-hidden">
                          {it.imageUrl ? (
                            <img src={it.imageUrl} alt={it.name} className="w-full h-full object-cover" />
                          ) : (
                            <Package className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-bold truncate leading-tight">{it.name}</div>
                          <div className="text-[10.5px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                            {it.uomName || 'pcs'} × <strong className="text-slate-900 dark:text-white">{it.quantity}</strong>
                          </div>
                          <div className="mt-1 inline-flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-emerald-700 text-white font-mono font-black text-[10px]">
                              {fmtCompactINR(it.salePrice)}
                            </span>
                            <span className="text-[9.5px] font-mono text-slate-400">
                              = {fmtCompactINR(Number(it.salePrice) * Number(it.quantity))}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60">
                    <button
                      type="button"
                      onClick={() => {
                        setCartPopupVisible(false);
                        navigateToView('cart');
                      }}
                      className="w-full h-8 rounded-xl border border-rose-300 dark:border-rose-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-extrabold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                    >
                      Go to Cart ({cartTotals.count} units) <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <motion.div
                    key={`bar-${popupSeq}`}
                    initial={{ scaleX: 1 }}
                    animate={{ scaleX: 0 }}
                    transition={{ duration: 3, ease: 'linear' }}
                    style={{ transformOrigin: 'left' }}
                    className="h-1 bg-gradient-to-r from-emerald-500 via-teal-400 to-violet-500"
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </header>
  );
}
