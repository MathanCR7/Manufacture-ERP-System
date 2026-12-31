import { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import {
  ChevronLeft,
  ChevronRight,
  LogOut,
  X,
  Plus,
  Minus,
  Store
} from 'lucide-react';
import {
  PORTAL_BRAND_NAME,
  PORTAL_BRAND_TAGLINE,
  PORTAL_NAV_ITEMS,
  PORTAL_NAV_GROUP_META,
  PORTAL_ROUTES
} from '../constants/portalConstants';
import { useCustomerPortal } from '../context/customerPortalContext';

// Exact animation springs & easings copied from ERP AppShell SidebarNav.jsx
const SPRING_PILL = { type: 'spring', stiffness: 420, damping: 34, mass: 0.8 };
const ACCORDION_EASE = [0.22, 1, 0.36, 1];
const BADGE_POP = {
  initial: { scale: 0.6, opacity: 0 },
  animate: { scale: 1, opacity: 1 },
  exit: { scale: 0.6, opacity: 0 },
  transition: { type: 'spring', stiffness: 500, damping: 24 }
};

function MiniIconBadge({ icon: Icon, toneClass, size = 'sm', active = false }) {
  const boxClass =
    size === 'md'
      ? 'h-6 w-6 rounded-md'
      : size === 'top'
        ? 'h-5.5 w-5.5 rounded-md'
        : 'h-4.5 w-4.5 rounded';
  const iconClass =
    size === 'md' ? 'h-3.5 w-3.5' : size === 'top' ? 'h-3 w-3' : 'h-3 w-3';

  return (
    <span
      className={`inline-flex shrink-0 items-center justify-center transition-all duration-200 ${boxClass} ${toneClass} ${
        active ? 'shadow-xs ring-1 ring-black/5 dark:ring-white/10 scale-105' : 'group-hover/btn:scale-105'
      }`}
    >
      <Icon className={iconClass} />
    </span>
  );
}

function AnimatedPlusMinus({ expanded, active }) {
  return (
    <span
      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md transition-colors ${
        active
          ? 'bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300'
          : 'text-slate-400 group-hover/btn:bg-slate-200/70 group-hover/btn:text-slate-600 dark:group-hover/btn:bg-slate-700/70 dark:group-hover/btn:text-slate-200'
      }`}
    >
      <motion.span
        animate={{ rotate: expanded ? 180 : 0 }}
        transition={{ duration: 0.2, ease: ACCORDION_EASE }}
        className="flex items-center justify-center"
      >
        {expanded ? <Minus className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
      </motion.span>
    </span>
  );
}

/**
 * HORECA Customer Store Sidebar using the exact ERP AppShell SidebarNav animations:
 * - MotionConfig reducedMotion="user"
 * - Smooth collapsible desktop rail (248px <-> 72px) with floating < / > toggle
 * - Colored MiniIconBadge squares on every item & group
 * - Spring layoutId active pill & left tree rail indicator dot
 * - Animated accordion groups with staggered child slides
 * - Fixed-position hover flyout/tooltip when collapsed (never clipped by scroll)
 */
export default function CustomerPortalSidebar() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    customer,
    navBadges,
    sidebarCollapsed,
    setSidebarCollapsed,
    toggleSidebar,
    mobileSidebarOpen,
    setMobileSidebarOpen,
    setLogoutConfirmOpen,
    setCartPopupVisible,
    setViewMode,
    setCartCollapsed
  } = useCustomerPortal();

  const [expandedGroups, setExpandedGroups] = useState({
    Shop: true,
    Orders: true,
    Accounts: true,
    Account: false
  });
  const [flyout, setFlyout] = useState(null);
  const closeTimerRef = useRef(null);

  const dashboardItem = useMemo(
    () => PORTAL_NAV_ITEMS.find((it) => it.id === 'dashboard'),
    []
  );

  const groupedSections = useMemo(
    () =>
      PORTAL_NAV_GROUP_META.map((meta) => ({
        ...meta,
        items: PORTAL_NAV_ITEMS.filter((it) => it.group === meta.id)
      })),
    []
  );

  const isActive = useCallback(
    (item) => item.matchPaths.includes(location.pathname),
    [location.pathname]
  );

  const activeGroupId = useMemo(() => {
    const hit = PORTAL_NAV_ITEMS.find((it) => it.matchPaths.includes(location.pathname));
    return hit?.group || null;
  }, [location.pathname]);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleCloseFlyout = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => setFlyout(null), 110);
  }, [clearCloseTimer]);

  const openFlyout = useCallback(
    (payload, targetEl) => {
      if (!sidebarCollapsed || !targetEl) return;
      clearCloseTimer();
      const rect = targetEl.getBoundingClientRect();
      const estHeight = payload.type === 'group' ? 220 : 48;
      const top = Math.max(12, Math.min(rect.top, window.innerHeight - estHeight - 16));
      setFlyout({ ...payload, pathname: location.pathname, top, left: rect.right + 12 });
    },
    [sidebarCollapsed, clearCloseTimer, location.pathname]
  );

  const activeFlyout =
    sidebarCollapsed && flyout && flyout.pathname === location.pathname ? flyout : null;

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  const toggleGroup = (groupId) => {
    setExpandedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  const handleItemNavigate = useCallback(
    (item) => {
      setFlyout(null);
      setCartPopupVisible(false);
      setMobileSidebarOpen(false);
      if (item.id === 'add_order') {
        setViewMode('list');
        setCartCollapsed(false);
      } else if (item.id === 'catalog') {
        setViewMode('grid');
      }
    },
    [setCartPopupVisible, setMobileSidebarOpen, setViewMode, setCartCollapsed]
  );

  const getGroupBadgeSum = (items) =>
    items.reduce((sum, it) => sum + (it.badgeKey ? navBadges[it.badgeKey] || 0 : 0), 0);

  const dashActive = dashboardItem ? isActive(dashboardItem) : false;

  return (
    <MotionConfig reducedMotion="user">
      {/* Desktop Collapsible Animated Sidebar */}
      <motion.aside
        initial={false}
        animate={{ width: sidebarCollapsed ? 60 : 206 }}
        transition={{ duration: 0.24, ease: ACCORDION_EASE }}
        className="hidden lg:flex flex-col shrink-0 h-screen relative z-40 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 select-none shadow-xs"
      >
        {/* Brand Header (HORECA with Store icon badge) */}
        <button
          type="button"
          onClick={() => navigate(PORTAL_ROUTES.store)}
          title={PORTAL_BRAND_NAME}
          aria-label="Go to Dashboard"
          className={`h-11 sm:h-12 shrink-0 border-b border-slate-200/80 dark:border-slate-800 flex items-center cursor-pointer transition-colors hover:bg-slate-50/70 dark:hover:bg-slate-800/40 ${
            sidebarCollapsed ? 'justify-center px-1.5' : 'gap-2 px-3'
          }`}
        >
          <motion.div
            whileHover={{ rotate: -6, scale: 1.06 }}
            transition={{ type: 'spring', stiffness: 420, damping: 20 }}
            className="w-7.5 h-7.5 rounded-lg bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 text-white flex items-center justify-center shrink-0 shadow-sm shadow-indigo-500/25"
          >
            <Store className="w-4 h-4 stroke-[2.2]" />
          </motion.div>
          <AnimatePresence initial={false}>
            {!sidebarCollapsed && (
              <motion.div
                key="brand-text"
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -6 }}
                transition={{ duration: 0.16 }}
                className="min-w-0 text-left leading-tight overflow-hidden"
              >
                <div className="font-black text-[13px] tracking-wide uppercase bg-gradient-to-r from-indigo-600 to-violet-600 dark:from-indigo-400 dark:to-violet-400 bg-clip-text text-transparent truncate">
                  {PORTAL_BRAND_NAME}
                </div>
                <div className="text-[8px] font-bold tracking-[0.12em] uppercase text-slate-400 dark:text-slate-500 truncate mt-0.5">
                  {PORTAL_BRAND_TAGLINE}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </button>

        {/* Floating Circular Collapse Toggle on Right Border */}
        <motion.button
          whileHover={{ scale: 1.12 }}
          whileTap={{ scale: 0.92 }}
          type="button"
          onClick={() => {
            setFlyout(null);
            toggleSidebar();
          }}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="absolute -right-2.5 top-[38px] z-50 w-5 h-5 rounded-full bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-sm hover:shadow text-slate-500 hover:text-indigo-600 dark:text-slate-300 dark:hover:text-indigo-300 flex items-center justify-center cursor-pointer transition-colors"
        >
          {sidebarCollapsed ? (
            <ChevronRight className="w-3 h-3" />
          ) : (
            <ChevronLeft className="w-3 h-3" />
          )}
        </motion.button>

        {/* Scrollable Navigation Tree */}
        <nav className="flex-1 overflow-y-auto overflow-x-hidden py-2 px-2 space-y-1.5 scrollbar-thin">
          {/* Overview: Dashboard Standalone Link */}
          {dashboardItem && (
            <div className="space-y-0.5">
              {!sidebarCollapsed && (
                <div className="px-2 text-[8.5px] font-bold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">
                  Overview
                </div>
              )}
              <div
                onMouseEnter={(e) =>
                  openFlyout(
                    {
                      type: 'link',
                      label: dashboardItem.label,
                      iconSpec: { icon: dashboardItem.icon, toneClass: dashboardItem.toneClass }
                    },
                    e.currentTarget
                  )
                }
                onMouseLeave={scheduleCloseFlyout}
                className={sidebarCollapsed ? 'flex justify-center' : ''}
              >
                <motion.div whileHover={sidebarCollapsed ? { scale: 1.06 } : { x: 2 }} whileTap={{ scale: 0.98 }}>
                  <Link
                    to={dashboardItem.path}
                    onClick={() => handleItemNavigate(dashboardItem)}
                    aria-current={dashActive ? 'page' : undefined}
                    className={`group/btn relative flex items-center rounded-lg transition-colors duration-150 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/50 ${
                      sidebarCollapsed ? 'h-9 w-9 justify-center' : 'w-full gap-2 px-2 py-1.5'
                    } ${
                      dashActive
                        ? 'font-semibold text-indigo-700 dark:text-indigo-300'
                        : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                    }`}
                  >
                    {dashActive && (
                      <motion.span
                        layoutId="cpSidebarActivePill"
                        transition={SPRING_PILL}
                        className="absolute inset-0 rounded-lg border border-indigo-100 bg-indigo-50 shadow-xs dark:border-indigo-900/40 dark:bg-indigo-500/15"
                      />
                    )}
                    <span className="relative z-10 flex items-center gap-2 min-w-0">
                      <MiniIconBadge
                        icon={dashboardItem.icon}
                        toneClass={dashboardItem.toneClass}
                        size={sidebarCollapsed ? 'md' : 'top'}
                        active={dashActive}
                      />
                      {!sidebarCollapsed && (
                        <span className="text-[11.5px] truncate">{dashboardItem.label}</span>
                      )}
                    </span>
                    {sidebarCollapsed && dashActive && (
                      <span className="absolute -right-0.5 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                    )}
                  </Link>
                </motion.div>
              </div>
            </div>
          )}

          {/* Animated Collapsible ERP Groups */}
          {groupedSections.map((group) => {
            const hasActiveChild = activeGroupId === group.id;
            const isExpanded = Boolean(expandedGroups[group.id]) || hasActiveChild;
            const groupBadgeCount = getGroupBadgeSum(group.items);

            return (
              <div
                key={group.id}
                onMouseEnter={(e) =>
                  openFlyout({ type: 'group', group }, e.currentTarget)
                }
                onMouseLeave={scheduleCloseFlyout}
                className={sidebarCollapsed ? 'flex flex-col items-center' : 'space-y-1'}
              >
                <motion.button
                  type="button"
                  whileHover={sidebarCollapsed ? { scale: 1.06 } : { x: 1.5 }}
                  whileTap={{ scale: 0.98 }}
                  transition={{ duration: 0.16, ease: ACCORDION_EASE }}
                  onClick={() => {
                    if (sidebarCollapsed) {
                      setSidebarCollapsed(false);
                      setExpandedGroups((prev) => ({ ...prev, [group.id]: true }));
                    } else {
                      toggleGroup(group.id);
                    }
                  }}
                  aria-expanded={sidebarCollapsed ? undefined : isExpanded}
                  className={`group/btn relative flex items-center rounded-lg border transition-all duration-200 cursor-pointer ${
                    sidebarCollapsed ? 'h-9 w-9 justify-center' : 'w-full gap-2 px-2 py-1.5'
                  } ${
                    hasActiveChild
                      ? 'border-indigo-100 bg-indigo-50/90 text-indigo-700 shadow-xs dark:border-indigo-900/40 dark:bg-indigo-500/10 dark:text-indigo-300'
                      : isExpanded && !sidebarCollapsed
                        ? 'border-slate-200/70 bg-slate-100/80 text-slate-900 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-100'
                        : 'border-transparent text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-200'
                  }`}
                >
                  <MiniIconBadge
                    icon={group.icon}
                    toneClass={group.toneClass}
                    size={sidebarCollapsed ? 'md' : 'top'}
                    active={hasActiveChild || isExpanded}
                  />

                  {!sidebarCollapsed && (
                    <>
                      <span
                        className={`flex-1 truncate text-left text-[11.5px] ${
                          hasActiveChild || isExpanded ? 'font-semibold' : 'font-medium'
                        }`}
                      >
                        {group.label}
                      </span>
                      <AnimatePresence initial={false}>
                        {groupBadgeCount > 0 && (
                          <motion.span
                            key={`gb-${group.id}`}
                            {...BADGE_POP}
                            className="mr-0.5 shrink-0 rounded-full bg-indigo-100 px-1.5 py-0.2 text-[9px] font-bold tabular-nums text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300"
                          >
                            {groupBadgeCount}
                          </motion.span>
                        )}
                      </AnimatePresence>
                      <AnimatedPlusMinus expanded={isExpanded} active={hasActiveChild} />
                    </>
                  )}

                  {sidebarCollapsed && hasActiveChild && (
                    <span className="absolute -right-0.5 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                  )}

                  {sidebarCollapsed && groupBadgeCount > 0 && (
                    <motion.span
                      {...BADGE_POP}
                      className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-indigo-600 px-1 text-[9px] font-extrabold tabular-nums text-white ring-2 ring-white dark:bg-indigo-500 dark:ring-slate-900"
                    >
                      {groupBadgeCount > 99 ? '99+' : groupBadgeCount}
                    </motion.span>
                  )}
                </motion.button>

                {/* Animated Accordion Children with Left Tree Line & Sliding Dot */}
                <AnimatePresence initial={false}>
                  {isExpanded && !sidebarCollapsed && (
                    <motion.div
                      key={`acc-${group.id}`}
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.26, ease: ACCORDION_EASE }}
                      className="w-full overflow-hidden"
                    >
                      <div className="ml-[16px] mt-0.5 space-y-0.5 border-l border-slate-200 pl-2.5 pb-0.5 dark:border-slate-800">
                        {group.items.map((item, idx) => {
                          const active = isActive(item);
                          const badgeCount = item.badgeKey ? navBadges[item.badgeKey] || 0 : 0;
                          return (
                            <motion.div
                              key={item.id}
                              initial={{ opacity: 0, x: -6 }}
                              animate={{ opacity: 1, x: 0 }}
                              transition={{
                                duration: 0.18,
                                delay: Math.min(idx * 0.025, 0.16),
                                ease: ACCORDION_EASE
                              }}
                              whileHover={{ x: 2 }}
                              whileTap={{ scale: 0.985 }}
                              className="relative"
                            >
                              <Link
                                to={item.path}
                                onClick={() => handleItemNavigate(item)}
                                aria-current={active ? 'page' : undefined}
                                className={`group/btn relative flex items-center justify-between gap-1.5 rounded-lg px-2 py-1 text-[11.5px] transition-colors duration-150 outline-none focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400/50 ${
                                  active
                                    ? 'font-semibold text-indigo-700 dark:text-indigo-300'
                                    : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                                }`}
                              >
                                {active && (
                                  <motion.span
                                    layoutId="cpSidebarActivePill"
                                    transition={SPRING_PILL}
                                    className="absolute inset-0 rounded-lg border border-indigo-100 bg-indigo-50 shadow-xs dark:border-indigo-900/40 dark:bg-indigo-500/15"
                                  />
                                )}
                                {active && (
                                  <motion.span
                                    layoutId="cpSidebarTreeDot"
                                    transition={SPRING_PILL}
                                    className="absolute -left-[14px] top-1/2 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-indigo-600 ring-2 ring-white dark:bg-indigo-400 dark:ring-slate-900"
                                  />
                                )}
                                <span className="relative z-10 flex min-w-0 items-center gap-1.5">
                                  <MiniIconBadge
                                    icon={item.icon}
                                    toneClass={item.toneClass}
                                    size="sm"
                                    active={active}
                                  />
                                  <span className="truncate">{item.label}</span>
                                </span>
                                <AnimatePresence initial={false}>
                                  {badgeCount > 0 && (
                                    <motion.span
                                      key={`ib-${item.id}`}
                                      {...BADGE_POP}
                                      className={`relative z-10 shrink-0 rounded-full px-1.5 py-0.2 text-[9px] font-bold tabular-nums ${
                                        item.id === 'wishlist'
                                          ? 'bg-rose-500 text-white'
                                          : item.id === 'cart'
                                            ? 'bg-emerald-600 text-white'
                                            : 'bg-indigo-600 text-white'
                                      }`}
                                    >
                                      {badgeCount > 99 ? '99+' : badgeCount}
                                    </motion.span>
                                  )}
                                </AnimatePresence>
                              </Link>
                            </motion.div>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </nav>

        {/* Bottom Subtle Account Chip */}
        {!sidebarCollapsed && (
          <div className="p-2 border-t border-slate-100 dark:border-slate-800 shrink-0">
            <div className="px-2 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 flex items-center gap-2 min-w-0">
              <span className="relative flex h-1.5 w-1.5 shrink-0">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-1.5 w-1.5 bg-emerald-500" />
              </span>
              <div className="min-w-0 leading-tight">
                <div className="text-[10.5px] font-bold text-slate-700 dark:text-slate-200 truncate">
                  {customer?.name || 'Customer'}
                </div>
                <div className="text-[8.5px] text-slate-400 truncate">
                  {PORTAL_BRAND_NAME} • Live
                </div>
              </div>
            </div>
          </div>
        )}
      </motion.aside>

      {/* Collapsed Desktop Fixed Flyout / Tooltip (Never Clipped by Scroll) */}
      <AnimatePresence>
        {activeFlyout && (
          <motion.div
            key={activeFlyout.type === 'group' ? `fly-${activeFlyout.group.id}` : `tip-${activeFlyout.label}`}
            initial={{ opacity: 0, x: -8, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -6, scale: 0.97 }}
            transition={{ duration: 0.16, ease: ACCORDION_EASE }}
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleCloseFlyout}
            style={{ top: activeFlyout.top, left: activeFlyout.left - 12 }}
            className="fixed z-[100] hidden pl-3 lg:block"
          >
            {activeFlyout.type === 'link' ? (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs font-semibold text-slate-800 shadow-xl backdrop-blur-xl dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100">
                <MiniIconBadge
                  icon={activeFlyout.iconSpec.icon}
                  toneClass={activeFlyout.iconSpec.toneClass}
                  size="sm"
                />
                <span>{activeFlyout.label}</span>
              </div>
            ) : (
              <div className="w-60 overflow-hidden rounded-2xl border border-slate-200/90 border-l-4 border-l-indigo-500 bg-white/95 py-2 shadow-2xl backdrop-blur-xl dark:border-slate-800 dark:border-l-indigo-400 dark:bg-slate-900/95">
                <div className="mb-1 flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2 dark:border-slate-800">
                  <span className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                    {activeFlyout.group.label}
                  </span>
                  <MiniIconBadge
                    icon={activeFlyout.group.icon}
                    toneClass={activeFlyout.group.toneClass}
                    size="sm"
                  />
                </div>
                <div className="space-y-0.5 px-2 py-1">
                  {activeFlyout.group.items.map((item) => {
                    const active = isActive(item);
                    const badgeCount = item.badgeKey ? navBadges[item.badgeKey] || 0 : 0;
                    return (
                      <Link
                        key={item.id}
                        to={item.path}
                        onClick={() => handleItemNavigate(item)}
                        className={`group/btn flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                          active
                            ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <MiniIconBadge
                            icon={item.icon}
                            toneClass={item.toneClass}
                            size="sm"
                            active={active}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {badgeCount > 0 && (
                          <span className="shrink-0 rounded-full bg-indigo-600 px-1.5 py-0.5 text-[9px] font-bold tabular-nums text-white">
                            {badgeCount}
                          </span>
                        )}
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile / Tablet Slide-Out Drawer (always expanded) */}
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
              className="relative z-10 w-[268px] h-full bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shadow-2xl"
            >
              <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                    <Store className="w-4 h-4 stroke-[2.2]" />
                  </div>
                  <div className="min-w-0 leading-tight">
                    <div className="font-black text-[14px] uppercase bg-gradient-to-r from-indigo-600 to-violet-600 dark:from-indigo-400 dark:to-violet-400 bg-clip-text text-transparent truncate">
                      {PORTAL_BRAND_NAME}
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
                {dashboardItem && (
                  <Link
                    to={dashboardItem.path}
                    onClick={() => handleItemNavigate(dashboardItem)}
                    className={`group/btn w-full h-10 px-2.5 rounded-xl flex items-center gap-2.5 text-[12.5px] transition-colors ${
                      dashActive
                        ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 font-bold'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium'
                    }`}
                  >
                    <MiniIconBadge
                      icon={dashboardItem.icon}
                      toneClass={dashboardItem.toneClass}
                      size="sm"
                      active={dashActive}
                    />
                    <span>{dashboardItem.label}</span>
                  </Link>
                )}

                {groupedSections.map((group) => (
                  <div key={group.id} className="space-y-0.5">
                    <div className="px-2.5 pb-1 text-[9.5px] font-bold uppercase tracking-[0.12em] text-slate-400">
                      {group.label}
                    </div>
                    {group.items.map((nav) => {
                      const active = isActive(nav);
                      const badge = nav.badgeKey ? navBadges[nav.badgeKey] || 0 : 0;
                      return (
                        <Link
                          key={nav.id}
                          to={nav.path}
                          onClick={() => handleItemNavigate(nav)}
                          aria-current={active ? 'page' : undefined}
                          className={`group/btn w-full h-9 px-2.5 rounded-xl flex items-center gap-2.5 text-[12.5px] transition-colors ${
                            active
                              ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 font-bold'
                              : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium'
                          }`}
                        >
                          <MiniIconBadge
                            icon={nav.icon}
                            toneClass={nav.toneClass}
                            size="sm"
                            active={active}
                          />
                          <span className="truncate">{nav.label}</span>
                          {badge > 0 && (
                            <span className="ml-auto px-1.5 py-0.2 rounded-full text-[9.5px] font-mono font-bold bg-indigo-600 text-white">
                              {badge}
                            </span>
                          )}
                        </Link>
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
    </MotionConfig>
  );
}
