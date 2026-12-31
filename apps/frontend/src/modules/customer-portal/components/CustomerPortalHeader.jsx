import { useState, useRef, useEffect } from 'react';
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
  ChevronRight,
  Maximize2,
  Minimize2,
  User,
  MapPin,
  HelpCircle
} from 'lucide-react';
import {
  PORTAL_BRAND_NAME,
  ORDER_STATUS_META,
  fmtINR,
  fmtCompactINR,
  getMinOrderQty
} from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Compact, sleek, fixed top header matching the ERP AppShell reference layout:
 * [Menu] [Page Title]  ...  [Fullscreen] [Search + Ctrl+K] [+ Add Order] [Cart ₹X] | [Theme] [Bell] [Avatar Dropdown]
 * Universal Search is strictly scoped to the logged-in customer's own orders, invoices, products & wishlist.
 */
export default function CustomerPortalHeader() {
  const {
    account,
    customer,
    customerInitials,
    isDark,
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
    unseenNotificationCount,
    seenNotifIdSet,
    markAllNotificationsSeen,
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
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(() =>
    typeof document !== 'undefined' ? Boolean(document.fullscreenElement) : false
  );

  const universalSearchRef = useRef(null);
  const mobileSearchRef = useRef(null);
  const searchInputRef = useRef(null);
  const bellRef = useRef(null);
  const profileRef = useRef(null);

  useEffect(() => {
    const onOutsideClick = (ev) => {
      const inDesktopSearch = universalSearchRef.current?.contains(ev.target);
      const inMobileSearch = mobileSearchRef.current?.contains(ev.target);
      if (!inDesktopSearch && !inMobileSearch) {
        setUniversalSearchOpen(false);
      }
      if (bellRef.current && !bellRef.current.contains(ev.target)) {
        setBellOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(ev.target)) {
        setProfileOpen(false);
      }
    };
    const onKeyDown = (ev) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        if (window.innerWidth < 768) {
          setMobileSearchOpen(true);
        } else {
          searchInputRef.current?.focus();
          setUniversalSearchOpen(true);
        }
      }
    };
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));

    document.addEventListener('mousedown', onOutsideClick);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      document.removeEventListener('mousedown', onOutsideClick);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, []);

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
      else await document.exitFullscreen();
    } catch {
      // ignore if browser blocks fullscreen
    }
  };

  const notifCount = customerNotifications.length;
  const hasUnseenNotif = unseenNotificationCount > 0;
  const hasSearchHits =
    universalResults.orders.length > 0 ||
    universalResults.products.length > 0 ||
    universalResults.wishlist.length > 0;

  const renderSearchDropdown = () => (
    <AnimatePresence>
      {universalSearchOpen && searchTerm.trim().length > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 4 }}
          transition={{ duration: 0.14 }}
          className="absolute right-0 left-0 md:left-auto md:w-[380px] mt-2 rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden z-[90] max-h-[400px] overflow-y-auto"
        >
          {!hasSearchHits ? (
            <div className="p-4 text-center text-xs text-slate-500">
              No matching orders, invoices, wishlist items, or products for &ldquo;{searchTerm}&rdquo;.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {universalResults.orders.length > 0 && (
                <div className="p-2">
                  <div className="px-2 py-1 text-[9.5px] font-black uppercase tracking-wider text-slate-400">
                    Your Orders ({universalResults.orders.length})
                  </div>
                  {universalResults.orders.map((ord) => (
                    <button
                      key={ord.id}
                      type="button"
                      onClick={() => {
                        setUniversalSearchOpen(false);
                        setMobileSearchOpen(false);
                        handleSelectOrder(ord);
                      }}
                      className="w-full px-2.5 py-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-bold text-xs text-indigo-600 dark:text-indigo-400 truncate">
                          {ord.orderNumber}
                          <span className="ml-1.5 font-sans text-[10px] font-semibold text-slate-500">
                            Customer Order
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
                        setMobileSearchOpen(false);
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
                        setMobileSearchOpen(false);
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
  );

  return (
    <header className="h-11 sm:h-12 flex items-center justify-between px-2.5 sm:px-3.5 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 z-40 shrink-0 gap-2 relative">
      {/* Left: Mobile Menu + Compact Page Title */}
      <div className="flex items-center gap-2 min-w-0">
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(true)}
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer shrink-0"
          aria-label="Open Navigation Menu"
        >
          <Menu className="w-4.5 h-4.5" />
        </button>
        <div className="min-w-0 leading-tight hidden sm:block">
          <h1 className="text-[13.5px] font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
            {pageMeta.isDashboard
              ? `Welcome, ${customer?.name || 'Customer'}`
              : pageMeta.title}
          </h1>
          <p className="text-[9.5px] text-slate-400 dark:text-slate-500 truncate">
            {pageMeta.isDashboard
              ? `${myOrders.length} orders • ${PORTAL_BRAND_NAME}`
              : `${PORTAL_BRAND_NAME}${account?.username ? ` • @${account.username}` : ''}`}
          </p>
        </div>
      </div>

      {/* Right Action Bar (compact 100%-zoom height, matched h-8 controls) */}
      <div className="flex items-center gap-1 sm:gap-1.5 md:gap-2 shrink-0">
        {/* Fullscreen Maximize / Minimize */}
        <button
          type="button"
          onClick={toggleFullscreen}
          className="hidden sm:flex h-8 w-8 items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 rounded-lg transition-colors cursor-pointer"
          title={isFullscreen ? 'Exit Fullscreen' : 'Full Screen'}
          aria-label={isFullscreen ? 'Exit Fullscreen' : 'Enter Fullscreen'}
        >
          {isFullscreen ? (
            <Minimize2 className="w-3.5 h-3.5" />
          ) : (
            <Maximize2 className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Universal Search Bar — matched h-8 with Add Order & Cart buttons */}
        <div ref={universalSearchRef} className="relative hidden md:block w-44 lg:w-56">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            value={searchTerm}
            onFocus={() => setUniversalSearchOpen(true)}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setUniversalSearchOpen(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setUniversalSearchOpen(false);
                searchInputRef.current?.blur();
              }
            }}
            placeholder="Search anything..."
            aria-label="Universal search across your products, orders, invoices, and wishlist"
            className="w-full h-8 py-1 pl-8 pr-12 rounded-lg bg-slate-100 hover:bg-slate-200/70 focus:bg-white dark:bg-slate-800 dark:hover:bg-slate-700/80 dark:focus:bg-slate-950 text-xs text-slate-800 dark:text-slate-100 placeholder:text-slate-500 dark:placeholder:text-slate-400 border border-transparent focus:border-indigo-400 outline-none transition-all"
          />
          {searchTerm ? (
            <button
              type="button"
              onClick={() => {
                setSearchTerm('');
                setUniversalSearchOpen(false);
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              aria-label="Clear search"
            >
              <X className="w-3 h-3" />
            </button>
          ) : (
            <kbd className="pointer-events-none absolute right-1.5 top-1/2 -translate-y-1/2 text-[9px] font-sans font-medium px-1 py-0.5 rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400">
              Ctrl+K
            </kbd>
          )}
          {renderSearchDropdown()}
        </div>

        {/* Mobile Search Icon Button */}
        <button
          type="button"
          onClick={() => {
            setMobileSearchOpen((prev) => !prev);
            setUniversalSearchOpen(true);
          }}
          className="md:hidden h-8 w-8 flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors cursor-pointer"
          title="Search anything..."
          aria-label="Search anything"
        >
          <Search className="w-4 h-4" />
        </button>

        {/* Attractive Gradient + Add Order Pill (same h-8 height as search bar) */}
        {pageMeta.id !== 'add_order' && (
          <motion.button
            whileHover={{ y: -1, scale: 1.02 }}
            whileTap={{ scale: 0.96 }}
            type="button"
            onClick={() => navigateToView('add_order')}
            className="hidden sm:inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-[11.5px] font-bold bg-gradient-to-r from-indigo-600 via-violet-600 to-purple-600 hover:from-indigo-500 hover:via-violet-500 hover:to-purple-500 text-white shadow-sm shadow-indigo-500/25 hover:shadow-md hover:shadow-indigo-500/35 transition-all cursor-pointer whitespace-nowrap"
          >
            <span className="w-3.5 h-3.5 rounded bg-white/20 flex items-center justify-center">
              <Plus className="w-2.5 h-2.5 stroke-[2.8]" />
            </span>
            <span>Add Order</span>
          </motion.button>
        )}

        {/* Attractive Rich Emerald Cart Pill (same h-8 height as search bar) */}
        <div className="relative">
          <motion.button
            ref={headerCartRef}
            type="button"
            onClick={handleHeaderCartClick}
            whileHover={{ y: -1, scale: 1.02 }}
            whileTap={{ scale: 0.95 }}
            key={`hdr-cart-${cartTotals.count}`}
            animate={cartTotals.count > 0 ? { scale: [1, 1.06, 1] } : {}}
            transition={{ duration: 0.24 }}
            className={`relative h-8 px-2.5 sm:px-3 rounded-lg text-[11.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap shadow-sm ${
              cartTotals.count > 0
                ? 'bg-gradient-to-r from-[#064635] via-[#0B6A4F] to-emerald-600 hover:from-[#053A2C] hover:to-emerald-500 text-white shadow-emerald-700/25 hover:shadow-md hover:shadow-emerald-700/35'
                : 'bg-emerald-50 hover:bg-emerald-100/90 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 text-[#064635] dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80'
            }`}
            title="Open / Toggle Order Cart"
          >
            <ShoppingCart className="w-3.5 h-3.5 shrink-0 stroke-[2.3]" />
            <span className="hidden xl:inline font-mono font-extrabold">
              {fmtCompactINR(cartTotals.estimatedTotal)}
            </span>
            <span className="hidden sm:inline xl:hidden">Cart</span>
            {cartTotals.count > 0 && (
              <motion.span
                initial={{ scale: 0.5 }}
                animate={{ scale: 1 }}
                transition={{ type: 'spring', stiffness: 500, damping: 22 }}
                className="min-w-[17px] h-[17px] px-1 rounded-full bg-amber-400 text-slate-900 font-mono font-black text-[9px] inline-flex items-center justify-center shadow-xs"
              >
                {cartTotals.count}
              </motion.span>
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
                      handleHeaderCartClick();
                    }}
                    className="w-full h-8 rounded-xl border border-rose-300 dark:border-rose-700 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-extrabold text-[11px] inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    Open Cart ({cartTotals.count} units) <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
                <motion.div
                  key={`bar-${popupSeq}`}
                  initial={{ scaleX: 1 }}
                  animate={{ scaleX: 0 }}
                  transition={{ duration: 3, ease: 'linear' }}
                  style={{ transformOrigin: 'left' }}
                  className="h-1 bg-gradient-to-r from-emerald-500 via-teal-400 to-indigo-500"
                />
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="h-5 w-px bg-slate-200 dark:bg-slate-700 hidden sm:block" />

        {/* Theme Toggle Icon Button */}
        <button
          type="button"
          onClick={toggleTheme}
          className="h-8 w-8 flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 rounded-full transition-colors cursor-pointer"
          aria-label={isDark ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          title={isDark ? 'Light Theme' : 'Dark Theme'}
        >
          {isDark ? (
            <Sun className="w-4 h-4 text-amber-400" />
          ) : (
            <Moon className="w-4 h-4" />
          )}
        </button>

        {/* Notification Bell with Unseen Cookie-Backed Dot Badge */}
        <div ref={bellRef} className="relative">
          <button
            type="button"
            onClick={() => {
              const nextOpen = !bellOpen;
              setBellOpen(nextOpen);
              setProfileOpen(false);
              if (nextOpen) markAllNotificationsSeen();
            }}
            className="relative h-8 w-8 flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-700 dark:hover:text-slate-200 rounded-full transition-colors cursor-pointer"
            title={hasUnseenNotif ? `${unseenNotificationCount} new notification(s)` : 'Notifications'}
            aria-label="Order notifications"
          >
            <Bell className="w-4 h-4" />
            {hasUnseenNotif && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-rose-500 ring-2 ring-white dark:ring-slate-900" />
            )}
          </button>

          <AnimatePresence>
            {bellOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                className="absolute right-0 mt-2 w-[290px] sm:w-[320px] rounded-2xl bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden z-[90]"
              >
                <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-extrabold truncate">
                      Your Notifications {notifCount > 0 ? `(${notifCount})` : ''}
                    </span>
                    {notifCount > 0 && (
                      <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
                        Marked seen
                      </span>
                    )}
                  </div>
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
                          markAllNotificationsSeen();
                          handleSelectOrder(n.order);
                        }}
                        className={`w-full px-3.5 py-2.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800 flex items-start gap-2.5 text-[11px] cursor-pointer ${
                          seenNotifIdSet?.has(String(n.id)) ? '' : 'bg-indigo-50/40 dark:bg-indigo-950/20'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${
                            n.tone === 'rose'
                              ? 'bg-rose-500'
                              : n.tone === 'emerald'
                                ? 'bg-emerald-500'
                                : 'bg-indigo-500'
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

        {/* Customer Avatar Dropdown (Profile, Addresses, Help, Logout) */}
        <div ref={profileRef} className="relative">
          <button
            type="button"
            onClick={() => {
              setProfileOpen((v) => !v);
              setBellOpen(false);
            }}
            className="flex items-center p-0.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            title={customer?.name || 'Account menu'}
            aria-label="Open account menu"
          >
            <div className="w-7 h-7 rounded-full bg-indigo-50 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-700 flex items-center justify-center font-black text-[10px] overflow-hidden">
              {customerInitials}
            </div>
          </button>

          <AnimatePresence>
            {profileOpen && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                transition={{ duration: 0.14 }}
                className="absolute right-0 mt-2 w-56 max-w-[calc(100vw-16px)] bg-white dark:bg-slate-900 rounded-xl shadow-2xl border border-slate-200 dark:border-slate-700 py-1.5 z-[95]"
              >
                <div className="px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 mb-1">
                  <p className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                    {customer?.name || account?.username}
                  </p>
                  <p className="text-[10.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    @{account?.username || 'customer'} • {PORTAL_BRAND_NAME}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    navigateToView('profile');
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                >
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  My Profile
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    navigateToView('addresses');
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                >
                  <MapPin className="w-3.5 h-3.5 text-slate-400" />
                  Delivery Addresses
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    navigateToView('help');
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5 text-slate-400" />
                  Help &amp; Support
                </button>
                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                <button
                  type="button"
                  onClick={() => {
                    setProfileOpen(false);
                    setLogoutConfirmOpen(true);
                  }}
                  className="w-full text-left px-3.5 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 flex items-center gap-2 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Logout
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      {/* Expandable Mobile Universal Search Bar */}
      <AnimatePresence>
        {mobileSearchOpen && (
          <motion.div
            ref={mobileSearchRef}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            className="md:hidden absolute left-0 right-0 top-full bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-3 py-2 shadow-lg z-50"
          >
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
              <input
                type="text"
                autoFocus
                value={searchTerm}
                onChange={(e) => {
                  setSearchTerm(e.target.value);
                  setUniversalSearchOpen(true);
                }}
                placeholder="Search products, orders, invoices..."
                className="w-full h-9 pl-9 pr-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs outline-none focus:ring-2 focus:ring-indigo-400"
              />
              <button
                type="button"
                onClick={() => {
                  setMobileSearchOpen(false);
                  setUniversalSearchOpen(false);
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 cursor-pointer"
                aria-label="Close search"
              >
                <X className="w-4 h-4" />
              </button>
              {renderSearchDropdown()}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
