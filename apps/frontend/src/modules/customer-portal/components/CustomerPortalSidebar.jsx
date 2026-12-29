import { useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { LogOut, X } from 'lucide-react';
import { PORTAL_NAV_ITEMS, PORTAL_ROUTES } from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Reusable Blue Icon Sidebar Rail for desktop + slide-out drawer for mobile/tablet.
 * Highlighted item stays synced with the current nested route under /customer-portal/*.
 */
export default function CustomerPortalSidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    company,
    customer,
    companyInitials,
    navBadges,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    setLogoutConfirmOpen,
    setCartPopupVisible,
    setViewMode,
    setCartCollapsed
  } = useCustomerPortal();

  const handleNav = (item) => {
    setCartPopupVisible(false);
    setMobileSidebarOpen(false);
    if (item.id === 'add_order') {
      setViewMode('list');
      setCartCollapsed(false);
    } else if (item.id === 'catalog') {
      setViewMode('grid');
    }
    navigate(item.path);
  };

  const isActive = (item) => item.matchPaths.includes(location.pathname);

  return (
    <>
      {/* Desktop Fixed Blue Icon Rail */}
      <aside className="hidden lg:flex flex-col items-center w-[62px] shrink-0 bg-[#2F588C] dark:bg-[#0D1E38] text-white sticky top-0 h-screen py-3 gap-1.5 z-40 shadow-md overflow-y-auto overflow-x-hidden">
        <button
          type="button"
          onClick={() => navigate(PORTAL_ROUTES.store)}
          className="w-10 h-10 rounded-xl bg-white text-[#2F588C] font-black text-[13px] tracking-tight flex items-center justify-center shrink-0 mb-2 shadow-sm cursor-pointer hover:scale-105 transition-transform"
          title={company?.companyName || 'Customer Portal'}
          aria-label="Go to Dashboard"
        >
          {companyInitials}
        </button>

        {PORTAL_NAV_ITEMS.map((nav) => {
          const Icon = nav.icon;
          const active = isActive(nav);
          const badge = nav.badgeKey ? navBadges[nav.badgeKey] || 0 : 0;
          return (
            <button
              key={nav.id}
              type="button"
              onClick={() => handleNav(nav)}
              title={nav.label}
              aria-label={nav.label}
              aria-current={active ? 'page' : undefined}
              className={`relative w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-all cursor-pointer ${
                active
                  ? 'bg-white text-[#2F588C] shadow-sm'
                  : 'text-white/80 hover:text-white hover:bg-white/15'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
              {badge > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-[16px] px-1 rounded-full bg-amber-400 text-slate-900 font-mono font-black text-[8.5px] inline-flex items-center justify-center border border-[#2F588C]">
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </button>
          );
        })}
      </aside>

      {/* Mobile / Tablet Slide-Out Drawer */}
      <AnimatePresence>
        {mobileSidebarOpen && (
          <div className="lg:hidden fixed inset-0 z-50 flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileSidebarOpen(false)}
              className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="relative z-10 w-[252px] h-full bg-[#2F588C] dark:bg-[#0D1E38] text-white flex flex-col p-3.5 gap-1 overflow-y-auto shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 pb-3 mb-2 border-b border-white/15">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-white text-[#2F588C] font-black text-xs flex items-center justify-center shrink-0">
                    {companyInitials}
                  </div>
                  <div className="min-w-0 leading-tight">
                    <div className="font-extrabold text-xs uppercase truncate">
                      {company?.companyName || 'Storefront'}
                    </div>
                    <div className="text-[10px] text-white/75 truncate">{customer?.name}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  className="p-1.5 rounded-lg hover:bg-white/15 cursor-pointer"
                  aria-label="Close menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {PORTAL_NAV_ITEMS.map((nav) => {
                const Icon = nav.icon;
                const active = isActive(nav);
                const badge = nav.badgeKey ? navBadges[nav.badgeKey] || 0 : 0;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => handleNav(nav)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full px-3 py-2 rounded-xl flex items-center gap-3 text-[12.5px] font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-white text-[#2F588C] font-bold shadow-xs'
                        : 'text-white/85 hover:bg-white/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{nav.label}</span>
                    {badge > 0 && (
                      <span
                        className={`ml-auto px-1.5 py-0.2 rounded-full text-[9.5px] font-mono font-black ${
                          active ? 'bg-[#2F588C] text-white' : 'bg-amber-400 text-slate-900'
                        }`}
                      >
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}

              <div className="mt-auto pt-3 border-t border-white/15">
                <button
                  type="button"
                  onClick={() => {
                    setMobileSidebarOpen(false);
                    setLogoutConfirmOpen(true);
                  }}
                  className="w-full px-3 py-2 rounded-xl flex items-center gap-3 text-[12.5px] font-bold text-rose-200 hover:bg-rose-500/20 cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Logout</span>
                </button>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
