import { useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronLeft, ChevronRight, LogOut, X } from 'lucide-react';
import {
  PORTAL_NAV_ITEMS,
  PORTAL_NAV_GROUPS,
  PORTAL_ROUTES
} from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Collapsible, attractive Customer Store Sidebar matching the ERP AppShell aesthetic:
 * - Desktop: smooth w-[236px] <-> w-[70px] with a floating circular < / > toggle on the border
 * - Grouped sections when expanded, centered icons with tooltips & pill badges when collapsed
 * - Mobile/Tablet: slide-out drawer with full labels, badges, and logout action
 */
export default function CustomerPortalSidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    company,
    customer,
    companyInitials,
    navBadges,
    sidebarCollapsed,
    toggleSidebar,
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

  const groupedItems = PORTAL_NAV_GROUPS.map((group) => ({
    group,
    items: PORTAL_NAV_ITEMS.filter((item) => item.group === group)
  }));

  const brandName = company?.companyName || 'VITTA INDUSTRIES';

  return (
    <>
      {/* Desktop Fixed Collapsible Sidebar */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 h-screen relative z-40 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 transition-all duration-200 ease-in-out select-none ${
          sidebarCollapsed ? 'w-[70px]' : 'w-[236px]'
        }`}
      >
        {/* Brand Header (height synced to fixed top header h-14 sm:h-16) */}
        <button
          type="button"
          onClick={() => navigate(PORTAL_ROUTES.store)}
          className={`h-14 sm:h-16 shrink-0 border-b border-slate-200/80 dark:border-slate-800 flex items-center cursor-pointer transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
            sidebarCollapsed ? 'justify-center px-2' : 'gap-2.5 px-4'
          }`}
          title={brandName}
          aria-label="Go to Dashboard"
        >
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-100 dark:border-indigo-800/70 flex items-center justify-center shrink-0 overflow-hidden shadow-2xs">
            {company?.logoUrl ? (
              <img
                src={company.logoUrl}
                alt={brandName}
                className="w-full h-full object-contain p-0.5"
              />
            ) : (
              <span className="font-black text-[12px] tracking-tight text-indigo-600 dark:text-indigo-300">
                {companyInitials}
              </span>
            )}
          </div>
          {!sidebarCollapsed && (
            <div className="min-w-0 text-left leading-tight">
              <div className="font-black text-[12.5px] tracking-wide uppercase text-indigo-600 dark:text-indigo-400 truncate">
                {brandName}
              </div>
              <div className="text-[9.5px] font-semibold tracking-[0.12em] uppercase text-slate-400 dark:text-slate-500 truncate mt-0.5">
                Customer Store Portal
              </div>
            </div>
          )}
        </button>

        {/* Floating Circular Collapse Toggle on Right Border (matches ERP reference) */}
        <button
          type="button"
          onClick={toggleSidebar}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="absolute -right-3 top-[52px] z-50 w-6 h-6 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm hover:shadow text-slate-500 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-300 flex items-center justify-center cursor-pointer transition-all hover:scale-105"
        >
          {sidebarCollapsed ? (
            <ChevronRight className="w-3.5 h-3.5" />
          ) : (
            <ChevronLeft className="w-3.5 h-3.5" />
          )}
        </button>

        {/* Scrollable Nav List */}
        <nav className="flex-1 overflow-y-auto overflow-x-hidden py-3 px-2.5 space-y-3">
          {groupedItems.map(({ group, items }) => (
            <div key={group} className="space-y-0.5">
              {!sidebarCollapsed ? (
                <div className="px-2.5 pb-1 text-[9.5px] font-bold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
                  {group}
                </div>
              ) : (
                group !== 'Overview' && (
                  <div className="h-px mx-2 mb-1.5 bg-slate-100 dark:bg-slate-800" />
                )
              )}

              {items.map((nav) => {
                const Icon = nav.icon;
                const active = isActive(nav);
                const badge = nav.badgeKey ? navBadges[nav.badgeKey] || 0 : 0;
                return (
                  <button
                    key={nav.id}
                    type="button"
                    onClick={() => handleNav(nav)}
                    title={sidebarCollapsed ? nav.label : undefined}
                    aria-label={nav.label}
                    aria-current={active ? 'page' : undefined}
                    className={`relative w-full h-9.5 rounded-xl flex items-center transition-all cursor-pointer group ${
                      sidebarCollapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
                    } ${
                      active
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 font-bold shadow-2xs ring-1 ring-indigo-100 dark:ring-indigo-900/60'
                        : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100 font-medium'
                    }`}
                  >
                    {active && (
                      <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r-full bg-indigo-600 dark:bg-indigo-400" />
                    )}
                    <Icon
                      className={`w-[17px] h-[17px] shrink-0 transition-transform group-hover:scale-105 ${
                        active ? 'text-indigo-600 dark:text-indigo-400' : ''
                      }`}
                    />
                    {!sidebarCollapsed && (
                      <span className="text-[12.5px] truncate">{nav.label}</span>
                    )}
                    {badge > 0 && (
                      <span
                        className={
                          sidebarCollapsed
                            ? 'absolute top-1 right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-indigo-600 text-white font-mono font-bold text-[8.5px] inline-flex items-center justify-center ring-2 ring-white dark:ring-slate-900'
                            : `ml-auto px-1.5 py-0.2 rounded-full text-[9.5px] font-mono font-bold ${
                                active
                                  ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`
                        }
                      >
                        {badge > 99 ? '99+' : badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Bottom Subtle Account Chip */}
        {!sidebarCollapsed && (
          <div className="p-2.5 border-t border-slate-100 dark:border-slate-800 shrink-0">
            <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 flex items-center gap-2 min-w-0">
              <div className="w-2 h-2 rounded-full bg-emerald-500 shrink-0" />
              <div className="min-w-0 leading-tight">
                <div className="text-[11px] font-bold text-slate-700 dark:text-slate-200 truncate">
                  {customer?.name || 'Customer'}
                </div>
                <div className="text-[9.5px] text-slate-400 truncate">B2B Portal Live</div>
              </div>
            </div>
          </div>
        )}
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
              className="fixed inset-0 bg-black/45 backdrop-blur-xs"
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ type: 'spring', stiffness: 360, damping: 32 }}
              className="relative z-10 w-[264px] h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl"
            >
              <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-950/70 border border-indigo-100 dark:border-indigo-800 flex items-center justify-center shrink-0 overflow-hidden">
                    {company?.logoUrl ? (
                      <img src={company.logoUrl} alt={brandName} className="w-full h-full object-contain p-0.5" />
                    ) : (
                      <span className="font-black text-[11px] text-indigo-600 dark:text-indigo-300">
                        {companyInitials}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 leading-tight">
                    <div className="font-black text-[12px] uppercase text-indigo-600 dark:text-indigo-400 truncate">
                      {brandName}
                    </div>
                    <div className="text-[9.5px] text-slate-400 truncate">{customer?.name}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(false)}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  aria-label="Close menu"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <nav className="flex-1 overflow-y-auto p-3 space-y-3">
                {groupedItems.map(({ group, items }) => (
                  <div key={group} className="space-y-0.5">
                    <div className="px-2.5 pb-1 text-[9.5px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      {group}
                    </div>
                    {items.map((nav) => {
                      const Icon = nav.icon;
                      const active = isActive(nav);
                      const badge = nav.badgeKey ? navBadges[nav.badgeKey] || 0 : 0;
                      return (
                        <button
                          key={nav.id}
                          type="button"
                          onClick={() => handleNav(nav)}
                          aria-current={active ? 'page' : undefined}
                          className={`w-full h-9.5 px-2.5 rounded-xl flex items-center gap-2.5 text-[12.5px] transition-all cursor-pointer ${
                            active
                              ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 font-bold'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium'
                          }`}
                        >
                          <Icon className="w-4 h-4 shrink-0" />
                          <span className="truncate">{nav.label}</span>
                          {badge > 0 && (
                            <span
                              className={`ml-auto px-1.5 py-0.2 rounded-full text-[9.5px] font-mono font-bold ${
                                active
                                  ? 'bg-indigo-600 text-white'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </nav>

              <div className="p-3 border-t border-slate-200 dark:border-slate-800 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setMobileSidebarOpen(false);
                    setLogoutConfirmOpen(true);
                  }}
                  className="w-full h-9 px-3 rounded-xl flex items-center gap-2.5 text-[12.5px] font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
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
