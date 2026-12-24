import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence, MotionConfig } from 'framer-motion';
import {
  LayoutDashboard,
  FlaskConical,
  Package,
  Calendar,
  Bell,
  Search,
  X,
  Plus,
  Minus,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  getGroupIconSpec,
  getStandaloneIconSpec,
  getItemIconSpec,
  stripLeadingEmoji,
} from './sidebarIcons';
import useCompanyStore from '@/app/store/companyStore';

const SIDEBAR_SECTIONS = [
  {
    id: 'overview',
    label: 'OVERVIEW',
    itemIds: [
      'productionDashboard',
      'labDashboard',
      'inventoryDashboard',
      'dashboard',
      'dashboards',
      'calendar',
    ],
  },
  {
    id: 'asset',
    label: 'ASSET',
    itemIds: ['assetManagement'],
  },
  {
    id: 'purchase',
    label: 'PURCHASE',
    itemIds: ['purchases', 'lab'],
  },
  {
    id: 'sales',
    label: 'SALES',
    itemIds: ['salesAndOrders', 'customerPortalSection'],
  },
  {
    id: 'humanResources',
    label: 'HUMAN RESOURCES',
    itemIds: ['hrm'],
  },
  {
    id: 'crm',
    label: 'CRM',
    itemIds: ['crm'],
  },
  {
    id: 'production',
    label: 'PRODUCTION',
    itemIds: ['production'],
  },
  {
    id: 'inventory',
    label: 'INVENTORY',
    itemIds: ['rmStock', 'products'],
  },
  {
    id: 'finance',
    label: 'FINANCE & REPORTS',
    itemIds: ['finance', 'expense', 'reports'],
  },
  {
    id: 'system',
    label: 'SYSTEM SETUP',
    itemIds: ['companyDirectory', 'itemSetup', 'parties', 'notifications', 'system'],
  },
];

const SPRING_PILL = { type: 'spring', stiffness: 420, damping: 34, mass: 0.8 };
const SPRING_ICON = { type: 'spring', stiffness: 460, damping: 28 };
const ACCORDION_EASE = [0.22, 1, 0.36, 1];

const BADGE_POP = {
  initial: { scale: 0.6, opacity: 0 },
  animate: { scale: 1, opacity: 1 },
  exit: { scale: 0.6, opacity: 0 },
  transition: { type: 'spring', stiffness: 500, damping: 24 },
};

const getCollapsedBadgeTone = (badgeKey) => {
  if (badgeKey === 'lowStock' || badgeKey === 'rmLowStock') {
    return 'bg-rose-500 text-white';
  }
  if (badgeKey === 'upcomingDeliveries') {
    return 'bg-indigo-600 text-white';
  }
  return 'bg-amber-500 text-white';
};

const useIsDesktop = () => {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true
  );

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = (e) => setIsDesktop(e.matches);
    onChange(mq);
    if (mq.addEventListener) {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, []);

  return isDesktop;
};

const MiniIconBadge = ({ icon: Icon, toneClass, size = 'sm', active = false }) => {
  const boxClass =
    size === 'md'
      ? 'h-7 w-7 rounded-lg'
      : size === 'top'
      ? 'h-6 w-6 rounded-lg'
      : 'h-5 w-5 rounded-md';
  const iconClass =
    size === 'md'
      ? 'h-4 w-4'
      : size === 'top'
      ? 'h-3.5 w-3.5'
      : 'h-3 w-3';

  return (
    <span
      className={`relative z-10 inline-flex flex-shrink-0 items-center justify-center transition-transform duration-200 group-hover/btn:scale-105 ${boxClass} ${toneClass} ${
        active ? 'shadow-xs ring-1 ring-inset ring-black/5 dark:ring-white/10' : ''
      }`}
    >
      <Icon className={iconClass} strokeWidth={2.1} />
    </span>
  );
};

const AnimatedPlusMinus = ({ expanded, active }) => (
  <span
    className={`relative flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md transition-colors duration-200 ${
      expanded
        ? 'bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-400'
        : active
        ? 'bg-indigo-100/80 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400'
        : 'text-slate-400 group-hover/btn:bg-slate-200/70 group-hover/btn:text-slate-600 dark:group-hover/btn:bg-slate-700/70 dark:group-hover/btn:text-slate-300'
    }`}
  >
    <AnimatePresence mode="wait" initial={false}>
      {expanded ? (
        <motion.span
          key="minus"
          initial={{ rotate: -90, opacity: 0, scale: 0.7 }}
          animate={{ rotate: 0, opacity: 1, scale: 1 }}
          exit={{ rotate: 90, opacity: 0, scale: 0.7 }}
          transition={{ duration: 0.16, ease: ACCORDION_EASE }}
          className="flex items-center justify-center"
        >
          <Minus className="h-3.5 w-3.5" />
        </motion.span>
      ) : (
        <motion.span
          key="plus"
          initial={{ rotate: 90, opacity: 0, scale: 0.7 }}
          animate={{ rotate: 0, opacity: 1, scale: 1 }}
          exit={{ rotate: -90, opacity: 0, scale: 0.7 }}
          transition={{ duration: 0.16, ease: ACCORDION_EASE }}
          className="flex items-center justify-center"
        >
          <Plus className="h-3.5 w-3.5" />
        </motion.span>
      )}
    </AnimatePresence>
  </span>
);

const SidebarNav = ({
  location,
  sidebarSearch,
  setSidebarSearch,
  isSidebarCollapsed,
  setIsSidebarCollapsed,
  isMobileMenuOpen,
  setIsMobileMenuOpen,
  sidebarLayout = [],
  filteredMenuGroups = [],
  expandedGroups = {},
  setExpandedGroups,
  toggleGroup,
  expandedNestedItems = {},
  setExpandedNestedItems,
  visibility = {},
  dashboardPath = '/dashboard',
  isItemActive,
  getCleanPath,
  getGroupBadgeCount,
  getItemBadgeCount,
  getItemBadgeColor,
}) => {
  const isDesktop = useIsDesktop();
  // Mobile drawer is always expanded even when desktop icon-rail preference is collapsed
  const collapsed = isSidebarCollapsed && isDesktop;
  const companyName = useCompanyStore((s) => s.company?.companyName);
  const fetchCompany = useCompanyStore((s) => s.fetchCompany);

  useEffect(() => {
    if (!companyName) {
      fetchCompany?.();
    }
  }, [companyName, fetchCompany]);

  const displayCompanyName = String(companyName || '').trim() || 'ERP';
  const isLongCompanyName = displayCompanyName.length > 14;

  const [flyout, setFlyout] = useState(null);
  const closeTimerRef = useRef(null);
  const navRef = useRef(null);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const scheduleCloseFlyout = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = setTimeout(() => {
      setFlyout(null);
    }, 110);
  }, [clearCloseTimer]);

  const openFlyout = useCallback(
    (payload, targetEl) => {
      if (!collapsed || !targetEl) return;
      clearCloseTimer();
      const rect = targetEl.getBoundingClientRect();
      const viewportH = window.innerHeight;
      const estHeight = payload.type === 'group' ? 320 : 48;
      const top = Math.max(12, Math.min(rect.top, viewportH - estHeight - 16));
      setFlyout({
        ...payload,
        pathname: location.pathname,
        top,
        left: rect.right + 12,
      });
    },
    [collapsed, clearCloseTimer, location.pathname]
  );

  // Derive visible flyout so it closes cleanly on collapse toggle or route change without an effect
  const activeFlyout =
    collapsed && flyout && flyout.pathname === location.pathname ? flyout : null;

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  // Close mobile drawer or flyout on Escape
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setFlyout(null);
        if (isMobileMenuOpen) setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileMenuOpen, setIsMobileMenuOpen]);

  // Auto-close mobile drawer when navigating to a new route
  const handleLinkClick = useCallback(() => {
    setFlyout(null);
    if (!isDesktop) setIsMobileMenuOpen(false);
  }, [isDesktop, setIsMobileMenuOpen]);

  const layoutMap = useMemo(() => {
    const map = new Map();
    sidebarLayout.forEach((entry) => map.set(entry.id, entry));
    return map;
  }, [sidebarLayout]);

  const groupMap = useMemo(() => {
    const map = new Map();
    filteredMenuGroups.forEach((g) => map.set(g.id, g));
    return map;
  }, [filteredMenuGroups]);

  const standaloneDefs = useMemo(() => {
    const p = location.pathname;
    return {
      productionDashboard: {
        id: 'productionDashboard',
        label: 'Production Dashboard',
        to: '/dashboard/production',
        icon: LayoutDashboard,
        visible: Boolean(visibility.showProductionDashboard),
        active: p === '/dashboard/production',
        accent: 'indigo',
      },
      labDashboard: {
        id: 'labDashboard',
        label: 'Lab / Quality Control',
        to: '/dashboard/lab',
        icon: FlaskConical,
        visible: Boolean(visibility.showLabDashboard),
        active: p === '/dashboard/lab',
        accent: 'indigo',
      },
      inventoryDashboard: {
        id: 'inventoryDashboard',
        label: 'Inventory / Stock',
        to: '/dashboard/inventory',
        icon: Package,
        visible: Boolean(visibility.showInventoryDashboard),
        active: p === '/dashboard/inventory',
        accent: 'indigo',
      },
      dashboard: {
        id: 'dashboard',
        label: 'Dashboard',
        to: dashboardPath,
        icon: LayoutDashboard,
        visible: Boolean(visibility.showDashboard),
        active: p === dashboardPath,
        accent: 'indigo',
      },
      calendar: {
        id: 'calendar',
        label: 'Operations Calendar',
        to: '/calendar',
        icon: Calendar,
        visible: Boolean(visibility.showCalendar),
        active: p === '/calendar',
        accent: 'indigo',
      },
      notifications: {
        id: 'notifications',
        label: 'Notifications Center',
        to: '/notifications',
        icon: Bell,
        visible: Boolean(visibility.showNotifications),
        active: p === '/notifications',
        accent: 'indigo',
      },
    };
  }, [location.pathname, visibility, dashboardPath]);

  // Organize every visible layout entry into clean ERP sections (no data dropped)
  const sections = useMemo(() => {
    const usedIds = new Set();

    const resolveEntry = (id) => {
      const entry = layoutMap.get(id);
      if (!entry) return null;
      if (entry.type === 'link') {
        const def = standaloneDefs[id];
        if (!def || !def.visible) return null;
        return { kind: 'link', def };
      }
      const group = groupMap.get(id);
      if (!group) return null;
      return { kind: 'group', group };
    };

    const built = SIDEBAR_SECTIONS.map((sec) => {
      const items = [];
      sec.itemIds.forEach((id) => {
        const resolved = resolveEntry(id);
        if (resolved) {
          usedIds.add(id);
          items.push(resolved);
        }
      });
      return { id: sec.id, label: sec.label, items };
    }).filter((sec) => sec.items.length > 0);

    // Safety net: append any future layout entry not yet mapped to a section
    const extras = [];
    sidebarLayout.forEach((entry) => {
      if (usedIds.has(entry.id)) return;
      const resolved = resolveEntry(entry.id);
      if (resolved) extras.push(resolved);
    });
    if (extras.length > 0) {
      built.push({ id: 'other', label: 'MORE', items: extras });
    }
    return built;
  }, [layoutMap, groupMap, standaloneDefs, sidebarLayout]);

  const totalMatches = useMemo(
    () =>
      sections.reduce(
        (sum, sec) =>
          sum +
          sec.items.reduce(
            (s, entry) =>
              s + (entry.kind === 'group' ? entry.group.filteredItems.length : 1),
            0
          ),
        0
      ),
    [sections]
  );

  // Choose ONE unique key to own the shared-element gliding active pill
  const { primaryPillKey, primaryDotKey } = useMemo(() => {
    let pill = null;
    let dot = null;
    for (const sec of sections) {
      for (const entry of sec.items) {
        if (entry.kind === 'link' && entry.def.active) {
          if (!pill) pill = `link:${entry.def.id}`;
        } else if (entry.kind === 'group') {
          const g = entry.group;
          const isExp = (Boolean(expandedGroups[g.id]) || Boolean(g.forceExpand)) && !collapsed;
          for (const item of g.filteredItems) {
            if (item.isNested) {
              const nestedExp =
                Boolean(expandedNestedItems[item.id]) ||
                Boolean(g.forceExpand) ||
                item.children.some(
                  (c) =>
                    isItemActive(c.path) ||
                    (c.path && location.pathname.startsWith(getCleanPath(c.path) + '/'))
                );
              if (isExp && nestedExp) {
                for (const child of item.children) {
                  if (isItemActive(child.path) && !pill) {
                    pill = `nested:${g.id}:${child.path}`;
                  }
                }
              }
            } else if (isExp && isItemActive(item.path)) {
              if (!pill) pill = `item:${g.id}:${item.path}`;
              if (!dot) dot = `dot:${g.id}:${item.path}`;
            }
          }
        }
      }
    }
    return { primaryPillKey: pill, primaryDotKey: dot };
  }, [sections, expandedGroups, expandedNestedItems, collapsed, isItemActive, getCleanPath, location.pathname]);

  return (
    <MotionConfig reducedMotion="user">
      {/* Mobile Backdrop Overlay */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            key="sidebar-mobile-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-40 bg-slate-900/50 backdrop-blur-[2px] md:hidden"
            onClick={() => setIsMobileMenuOpen(false)}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* Main Sidebar Container */}
      <aside
        style={{ transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)' }}
        className={`fixed inset-y-0 left-0 z-50 flex flex-col border-r border-slate-200 bg-white shadow-2xl transition-[transform,width] duration-300 dark:border-slate-800 dark:bg-slate-900 md:relative md:translate-x-0 md:shadow-none ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        } ${collapsed ? 'w-[284px] md:w-[76px]' : 'w-[284px] sm:w-72'}`}
        aria-label="Primary Navigation"
      >
        {/* Floating Desktop Collapse / Expand Toggle */}
        <motion.button
          type="button"
          whileHover={{ scale: 1.1 }}
          whileTap={{ scale: 0.92 }}
          transition={SPRING_ICON}
          onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          className="absolute -right-3.5 top-[48px] z-[60] hidden h-7 w-7 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-400 shadow-md transition-colors hover:border-indigo-200 hover:text-indigo-600 hover:shadow-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/40 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:border-indigo-500/40 dark:hover:text-indigo-400 md:flex"
          title={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
          aria-label={collapsed ? 'Expand Sidebar' : 'Collapse Sidebar'}
        >
          <motion.span
            animate={{ rotate: collapsed ? 180 : 0 }}
            transition={SPRING_ICON}
            className="flex items-center justify-center"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </motion.span>
        </motion.button>

        {/* Brand Header */}
        <div className="flex h-16 w-full flex-shrink-0 items-center overflow-hidden border-b border-slate-200 bg-slate-50/90 dark:border-slate-800 dark:bg-slate-900/60">
          {collapsed ? (
            <div className="flex w-full justify-center px-2">
              <motion.button
                type="button"
                whileHover={{ scale: 1.07 }}
                whileTap={{ scale: 0.94 }}
                transition={SPRING_ICON}
                onClick={() => setIsSidebarCollapsed(false)}
                className="group flex h-11 w-11 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50/80 text-indigo-600 shadow-sm transition-colors hover:bg-indigo-100 dark:border-indigo-900/50 dark:bg-indigo-950/40 dark:text-indigo-400 dark:hover:bg-indigo-500/20"
                title={`${displayCompanyName} — Expand Sidebar`}
                aria-label={`${displayCompanyName} — Expand Sidebar`}
              >
                <img
                  src="/favicon.ico"
                  onError={(e) => {
                    e.currentTarget.src = '/favicon.svg';
                  }}
                  alt={displayCompanyName}
                  className="h-6 w-6 flex-shrink-0 object-contain transition-transform duration-200 group-hover:scale-110"
                />
              </motion.button>
            </div>
          ) : (
            <div className="flex w-full items-center justify-between gap-2 px-3 sm:px-4">
              <motion.div
                initial={{ opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.22, ease: ACCORDION_EASE }}
                className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden"
              >
                <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl border border-indigo-100 bg-indigo-50/90 shadow-sm dark:border-indigo-900/50 dark:bg-indigo-950/50">
                  <img
                    src="/favicon.ico"
                    onError={(e) => {
                      e.currentTarget.src = '/favicon.svg';
                    }}
                    alt={displayCompanyName}
                    className="h-5 w-5 object-contain"
                  />
                </div>
                <div className="flex min-w-0 flex-1 flex-col leading-tight">
                  <span
                    title={displayCompanyName}
                    className={`line-clamp-2 break-words bg-gradient-to-r from-indigo-600 to-violet-600 bg-clip-text font-extrabold uppercase tracking-tight text-transparent dark:from-indigo-400 dark:to-violet-400 ${
                      isLongCompanyName
                        ? 'text-[13px] leading-[1.15] sm:text-[13.5px]'
                        : 'text-base leading-none sm:text-[17px]'
                    }`}
                  >
                    {displayCompanyName}
                  </span>
                  <span className="mt-0.5 truncate text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500 sm:text-[9.5px]">
                    ERP Control Suite
                  </span>
                </div>
              </motion.div>

              <button
                type="button"
                className="shrink-0 rounded-lg p-1.5 text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200 md:hidden"
                onClick={() => setIsMobileMenuOpen(false)}
                aria-label="Close Navigation Menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          )}
        </div>

        {/* Search Input (Expanded / Mobile Drawer) */}
        <AnimatePresence initial={false}>
          {!collapsed && (
            <motion.div
              key="sidebar-search-wrap"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2, ease: ACCORDION_EASE }}
              className="flex-shrink-0 overflow-hidden"
            >
              <div className="px-3 pb-2 pt-3">
                <div className="relative flex items-center">
                  <Search className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400" />
                  <input
                    type="text"
                    value={sidebarSearch}
                    onChange={(e) => setSidebarSearch(e.target.value)}
                    placeholder="Search navigation..."
                    className="w-full rounded-xl border border-slate-200/80 bg-slate-50 py-2 pl-9 pr-14 text-[13px] text-slate-700 placeholder-slate-400 transition-all hover:bg-slate-100 focus:border-indigo-300 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-700/70 dark:bg-slate-800/80 dark:text-slate-200 dark:placeholder-slate-500 dark:hover:bg-slate-800 dark:focus:border-indigo-500/50 dark:focus:bg-slate-800"
                    aria-label="Search navigation menu"
                  />
                  <AnimatePresence>
                    {sidebarSearch && (
                      <motion.div
                        initial={{ opacity: 0, scale: 0.85 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0, scale: 0.85 }}
                        transition={{ duration: 0.14 }}
                        className="absolute right-2 flex items-center gap-1"
                      >
                        <span className="rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-400">
                          {totalMatches}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSidebarSearch('')}
                          className="rounded-md p-1 text-slate-400 transition-colors hover:bg-slate-200/70 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-200"
                          aria-label="Clear navigation search"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Scrollable Navigation Sections */}
        <nav
          ref={navRef}
          onScroll={() => setFlyout(null)}
          className="scrollbar-thin flex-1 overflow-y-auto overflow-x-hidden scroll-smooth px-2.5 pb-4 pt-2"
        >
          {sections.length === 0 ? (
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              className="mx-1 mt-6 flex flex-col items-center rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center dark:border-slate-800 dark:bg-slate-800/40"
            >
              <Search className="mb-2 h-6 w-6 text-slate-400" />
              <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                No matching menu items
              </p>
              <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                Try another module or page name
              </p>
              {sidebarSearch && (
                <button
                  type="button"
                  onClick={() => setSidebarSearch('')}
                  className="mt-3 rounded-lg bg-indigo-50 px-3 py-1.5 text-[11px] font-semibold text-indigo-700 transition-colors hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-400 dark:hover:bg-indigo-500/25"
                >
                  Clear search
                </button>
              )}
            </motion.div>
          ) : (
            sections.map((section, sectionIdx) => (
              <div
                key={section.id}
                className={sectionIdx > 0 ? (collapsed ? 'mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80' : 'mt-5') : ''}
              >
                {/* Uppercase Section Header */}
                {!collapsed && (
                  <div className="mb-1.5 flex items-center px-3">
                    <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">
                      {section.label}
                    </span>
                  </div>
                )}

                <div className="space-y-1">
                  {section.items.map((entry) => {
                    if (entry.kind === 'link') {
                      const { def } = entry;
                      const iconSpec = getStandaloneIconSpec(def.id, def.icon);
                      const isRose = def.accent === 'rose';
                      const ownPill = primaryPillKey === `link:${def.id}`;

                      return (
                        <div
                          key={def.id}
                          className={`relative flex ${collapsed ? 'justify-center' : ''}`}
                          onMouseEnter={(e) =>
                            openFlyout(
                              {
                                type: 'link',
                                label: def.label,
                                accent: def.accent,
                                iconSpec,
                              },
                              e.currentTarget
                            )
                          }
                          onMouseLeave={scheduleCloseFlyout}
                        >
                          <motion.div
                            whileHover={collapsed ? { scale: 1.06 } : { x: 2 }}
                            whileTap={{ scale: 0.97 }}
                            transition={{ duration: 0.16, ease: ACCORDION_EASE }}
                            className={collapsed ? 'w-11' : 'w-full'}
                          >
                            <Link
                              to={def.to}
                              onClick={handleLinkClick}
                              aria-current={def.active ? 'page' : undefined}
                              className={`group/btn relative flex items-center rounded-xl transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                                collapsed ? 'h-11 w-11 justify-center' : 'w-full gap-2.5 px-2.5 py-2'
                              } ${
                                def.active
                                  ? isRose
                                    ? 'font-semibold text-rose-700 dark:text-rose-400'
                                    : 'font-semibold text-indigo-700 dark:text-indigo-400'
                                  : 'border border-transparent text-slate-600 hover:bg-slate-100/90 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/80 dark:hover:text-slate-200'
                              }`}
                            >
                              {def.active &&
                                (ownPill ? (
                                  <motion.span
                                    layoutId="sidebarActivePill"
                                    transition={SPRING_PILL}
                                    className={`absolute inset-0 z-0 rounded-xl border shadow-sm ${
                                      isRose
                                        ? 'border-rose-200 bg-rose-50 dark:border-rose-900/40 dark:bg-rose-500/10'
                                        : 'border-indigo-100 bg-indigo-50 dark:border-indigo-900/40 dark:bg-indigo-500/10'
                                    }`}
                                  />
                                ) : (
                                  <span
                                    className={`absolute inset-0 rounded-xl border shadow-sm ${
                                      isRose
                                        ? 'border-rose-200 bg-rose-50 dark:border-rose-900/40 dark:bg-rose-500/10'
                                        : 'border-indigo-100 bg-indigo-50 dark:border-indigo-900/40 dark:bg-indigo-500/10'
                                    }`}
                                  />
                                ))}

                              <MiniIconBadge
                                icon={iconSpec.icon}
                                toneClass={iconSpec.toneClass}
                                size={collapsed ? 'md' : 'top'}
                                active={def.active}
                              />

                              {!collapsed && (
                                <span className="relative z-10 flex-1 truncate text-left text-[13px] font-medium">
                                  {def.label}
                                </span>
                              )}

                              {collapsed && def.active && (
                                <span
                                  className={`absolute -right-0.5 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full ${
                                    isRose ? 'bg-rose-500 dark:bg-rose-400' : 'bg-indigo-600 dark:bg-indigo-400'
                                  }`}
                                />
                              )}
                            </Link>
                          </motion.div>
                        </div>
                      );
                    }

                    const { group } = entry;
                    const groupIconSpec = getGroupIconSpec(group.id, group.icon);
                    const isExpanded = Boolean(expandedGroups[group.id]) || Boolean(group.forceExpand);
                    const visibleItems = group.filteredItems;
                    const groupBadgeCount = getGroupBadgeCount(group.id);
                    const hasActiveChild = visibleItems.some((item) =>
                      item.isNested
                        ? item.children?.some((child) => isItemActive(child.path))
                        : isItemActive(item.path)
                    );

                    return (
                      <div
                        key={group.id}
                        className={`relative flex w-full flex-col ${collapsed ? 'items-center' : ''}`}
                        onMouseEnter={(e) =>
                          openFlyout({ type: 'group', group, iconSpec: groupIconSpec }, e.currentTarget)
                        }
                        onMouseLeave={scheduleCloseFlyout}
                      >
                        {/* Group Accordion Trigger */}
                        <motion.button
                          type="button"
                          whileHover={collapsed ? { scale: 1.06 } : { x: 1.5 }}
                          whileTap={{ scale: 0.98 }}
                          transition={{ duration: 0.16, ease: ACCORDION_EASE }}
                          onClick={() => {
                            if (collapsed) {
                              setIsSidebarCollapsed(false);
                              setExpandedGroups({ [group.id]: true });
                            } else {
                              toggleGroup(group.id);
                            }
                          }}
                          aria-expanded={collapsed ? undefined : isExpanded}
                          className={`group/btn relative flex items-center rounded-xl border transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                            collapsed ? 'h-11 w-11 justify-center' : 'w-full gap-2.5 px-2.5 py-2'
                          } ${
                            hasActiveChild
                              ? 'border-indigo-100 bg-indigo-50/90 text-indigo-700 shadow-sm dark:border-indigo-900/40 dark:bg-indigo-500/10 dark:text-indigo-400'
                              : isExpanded && !collapsed
                              ? 'border-slate-200/70 bg-slate-100/80 text-slate-900 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-100'
                              : 'border-transparent text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-200'
                          }`}
                        >
                          <MiniIconBadge
                            icon={groupIconSpec.icon}
                            toneClass={groupIconSpec.toneClass}
                            size={collapsed ? 'md' : 'top'}
                            active={hasActiveChild || isExpanded}
                          />

                          {!collapsed && (
                            <>
                              <span
                                className={`flex-1 truncate text-left text-[13px] ${
                                  hasActiveChild || isExpanded ? 'font-semibold' : 'font-medium'
                                }`}
                              >
                                {group.title}
                              </span>

                              <AnimatePresence initial={false}>
                                {groupBadgeCount > 0 && (
                                  <motion.span
                                    key={`gbadge-${group.id}`}
                                    {...BADGE_POP}
                                    className="mr-0.5 flex-shrink-0 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-bold tabular-nums text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-400"
                                  >
                                    {groupBadgeCount}
                                  </motion.span>
                                )}
                              </AnimatePresence>

                              <AnimatedPlusMinus expanded={isExpanded} active={hasActiveChild} />
                            </>
                          )}

                          {/* Collapsed Rail Active Bar */}
                          {collapsed && hasActiveChild && (
                            <span className="absolute -right-0.5 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                          )}

                          {/* Collapsed Rail Count Badge */}
                          {collapsed && groupBadgeCount > 0 && (
                            <motion.span
                              {...BADGE_POP}
                              className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-indigo-600 px-1 text-[9px] font-extrabold tabular-nums text-white ring-2 ring-white dark:bg-indigo-500 dark:ring-slate-900"
                            >
                              {groupBadgeCount > 99 ? '99+' : groupBadgeCount}
                            </motion.span>
                          )}
                        </motion.button>

                        {/* Smooth Animated Accordion Children */}
                        <AnimatePresence initial={false}>
                          {isExpanded && !collapsed && (
                            <motion.div
                              key={`acc-${group.id}`}
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.26, ease: ACCORDION_EASE }}
                              className="w-full overflow-hidden"
                            >
                              <div className="ml-[21px] mt-1.5 space-y-0.5 border-l border-slate-200 pl-3 pb-1 dark:border-slate-800">
                                {visibleItems.map((item, idx) => {
                                  if (item.isNested) {
                                    const isChildActive = item.children.some(
                                      (child) =>
                                        isItemActive(child.path) ||
                                        (child.path &&
                                          location.pathname.startsWith(getCleanPath(child.path) + '/'))
                                    );
                                    const isNestedOpen =
                                      Boolean(expandedNestedItems[item.id]) ||
                                      isChildActive ||
                                      Boolean(group.forceExpand);
                                    const nestedIconSpec = getGroupIconSpec(item.id);

                                    return (
                                      <motion.div
                                        key={item.id || item.name}
                                        initial={{ opacity: 0, x: -6 }}
                                        animate={{ opacity: 1, x: 0 }}
                                        transition={{
                                          duration: 0.18,
                                          delay: Math.min(idx * 0.025, 0.16),
                                          ease: ACCORDION_EASE,
                                        }}
                                        className="my-1"
                                      >
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setExpandedNestedItems((prev) => ({
                                              ...prev,
                                              [item.id]: !expandedNestedItems[item.id],
                                            }))
                                          }
                                          aria-expanded={isNestedOpen}
                                          className={`group/btn flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-semibold transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                                            isChildActive
                                              ? 'border border-indigo-200 bg-gradient-to-r from-indigo-50 to-violet-50 text-indigo-700 shadow-sm dark:border-indigo-800/80 dark:from-indigo-950/60 dark:to-violet-950/40 dark:text-indigo-300'
                                              : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
                                          }`}
                                        >
                                          <span className="flex min-w-0 items-center gap-2">
                                            <MiniIconBadge
                                              icon={nestedIconSpec.icon}
                                              toneClass={nestedIconSpec.toneClass}
                                              size="sm"
                                              active={isChildActive || isNestedOpen}
                                            />
                                            <span className="truncate">{stripLeadingEmoji(item.name)}</span>
                                            {isChildActive && (
                                              <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-indigo-500 animate-pulse" />
                                            )}
                                          </span>
                                          <motion.span
                                            animate={{ rotate: isNestedOpen ? 180 : 0 }}
                                            transition={{ duration: 0.2, ease: ACCORDION_EASE }}
                                            className="flex flex-shrink-0 items-center"
                                          >
                                            <ChevronDown
                                              className={`h-3.5 w-3.5 ${
                                                isNestedOpen ? 'text-indigo-500 dark:text-indigo-400' : 'text-slate-400'
                                              }`}
                                            />
                                          </motion.span>
                                        </button>

                                        <AnimatePresence initial={false}>
                                          {isNestedOpen && (
                                            <motion.div
                                              key={`nested-${item.id}`}
                                              initial={{ height: 0, opacity: 0 }}
                                              animate={{ height: 'auto', opacity: 1 }}
                                              exit={{ height: 0, opacity: 0 }}
                                              transition={{ duration: 0.22, ease: ACCORDION_EASE }}
                                              className="overflow-hidden"
                                            >
                                              <div className="ml-3 mt-1 space-y-0.5 border-l-2 border-indigo-200/80 pl-2.5 py-0.5 dark:border-indigo-800/70">
                                                {item.children.map((child, cIdx) => {
                                                  const childActive = isItemActive(child.path);
                                                  const childIconSpec = getItemIconSpec(child.path);
                                                  const ownChildPill =
                                                    primaryPillKey === `nested:${group.id}:${child.path}`;

                                                  return (
                                                    <motion.div
                                                      key={child.path}
                                                      initial={{ opacity: 0, x: -6 }}
                                                      animate={{ opacity: 1, x: 0 }}
                                                      transition={{
                                                        duration: 0.16,
                                                        delay: Math.min(cIdx * 0.03, 0.12),
                                                        ease: ACCORDION_EASE,
                                                      }}
                                                      whileHover={{ x: 2 }}
                                                    >
                                                      <Link
                                                        to={child.path}
                                                        onClick={handleLinkClick}
                                                        aria-current={childActive ? 'page' : undefined}
                                                        className={`group/btn relative flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                                                          childActive
                                                            ? 'font-bold text-indigo-700 dark:text-indigo-300'
                                                            : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/60 dark:hover:text-slate-100'
                                                        }`}
                                                      >
                                                        {childActive &&
                                                          (ownChildPill ? (
                                                            <motion.span
                                                              layoutId="sidebarActivePill"
                                                              transition={SPRING_PILL}
                                                              className="absolute inset-0 rounded-lg border border-indigo-100 bg-indigo-50 shadow-sm dark:border-indigo-900/40 dark:bg-indigo-500/15"
                                                            />
                                                          ) : (
                                                            <span className="absolute inset-0 rounded-lg border border-indigo-100 bg-indigo-50 shadow-sm dark:border-indigo-900/40 dark:bg-indigo-500/15" />
                                                          ))}
                                                        <span className="relative z-10 flex min-w-0 items-center gap-2">
                                                          <MiniIconBadge
                                                            icon={childIconSpec.icon}
                                                            toneClass={childIconSpec.toneClass}
                                                            size="sm"
                                                            active={childActive}
                                                          />
                                                          <span className="truncate">
                                                            {stripLeadingEmoji(child.name)}
                                                          </span>
                                                        </span>
                                                        {childActive && (
                                                          <ChevronRight className="relative z-10 h-3 w-3 flex-shrink-0 text-indigo-500 dark:text-indigo-400" />
                                                        )}
                                                      </Link>
                                                    </motion.div>
                                                  );
                                                })}
                                              </div>
                                            </motion.div>
                                          )}
                                        </AnimatePresence>
                                      </motion.div>
                                    );
                                  }

                                  const active = isItemActive(item.path);
                                  const itemIconSpec = getItemIconSpec(item.path);
                                  const badgeCount = item.badgeKey ? getItemBadgeCount(item.badgeKey) : 0;
                                  const ownPill = primaryPillKey === `item:${group.id}:${item.path}`;
                                  const ownDot = primaryDotKey === `dot:${group.id}:${item.path}`;

                                  return (
                                    <motion.div
                                      key={item.path}
                                      initial={{ opacity: 0, x: -6 }}
                                      animate={{ opacity: 1, x: 0 }}
                                      transition={{
                                        duration: 0.18,
                                        delay: Math.min(idx * 0.022, 0.18),
                                        ease: ACCORDION_EASE,
                                      }}
                                      whileHover={{ x: 2 }}
                                      whileTap={{ scale: 0.985 }}
                                      className="relative"
                                    >
                                      <Link
                                        to={item.path}
                                        onClick={handleLinkClick}
                                        aria-current={active ? 'page' : undefined}
                                        className={`group/btn relative flex items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[12.5px] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                                          active
                                            ? 'font-semibold text-indigo-700 dark:text-indigo-300'
                                            : 'text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                                        }`}
                                      >
                                        {active &&
                                          (ownPill ? (
                                            <motion.span
                                              layoutId="sidebarActivePill"
                                              transition={SPRING_PILL}
                                              className="absolute inset-0 rounded-xl border border-indigo-100 bg-indigo-50 shadow-sm dark:border-indigo-900/40 dark:bg-indigo-500/15"
                                            />
                                          ) : (
                                            <span className="absolute inset-0 rounded-xl border border-indigo-100 bg-indigo-50 shadow-sm dark:border-indigo-900/40 dark:bg-indigo-500/15" />
                                          ))}

                                        {active &&
                                          (ownDot ? (
                                            <motion.span
                                              layoutId="sidebarTreeDot"
                                              transition={SPRING_PILL}
                                              className="absolute -left-[16.5px] top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-indigo-600 ring-[3px] ring-white dark:bg-indigo-400 dark:ring-slate-900"
                                            />
                                          ) : (
                                            <span className="absolute -left-[16.5px] top-1/2 h-2 w-2 -translate-y-1/2 rounded-full bg-indigo-600 ring-[3px] ring-white dark:bg-indigo-400 dark:ring-slate-900" />
                                          ))}

                                        <span className="relative z-10 flex min-w-0 items-center gap-2">
                                          <MiniIconBadge
                                            icon={itemIconSpec.icon}
                                            toneClass={itemIconSpec.toneClass}
                                            size="sm"
                                            active={active}
                                          />
                                          <span className="truncate">{stripLeadingEmoji(item.name)}</span>
                                        </span>

                                        <AnimatePresence initial={false}>
                                          {badgeCount > 0 && (
                                            <motion.span
                                              key={`ibadge-${item.path}`}
                                              {...BADGE_POP}
                                              className={`relative z-10 ml-2 flex-shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${getItemBadgeColor(
                                                item.badgeKey
                                              )}`}
                                            >
                                              {badgeCount}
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
                </div>
              </div>
            ))
          )}
        </nav>
      </aside>

      {/* Fixed-Position Collapsed Desktop Flyout / Tooltip (Never Clipped by Scroll) */}
      <AnimatePresence>
        {activeFlyout && (
          <motion.div
            key={activeFlyout.type === 'group' ? `flyout-${activeFlyout.group.id}` : `tip-${activeFlyout.label}`}
            initial={{ opacity: 0, x: -8, scale: 0.96 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: -6, scale: 0.97 }}
            transition={{ duration: 0.16, ease: ACCORDION_EASE }}
            onMouseEnter={clearCloseTimer}
            onMouseLeave={scheduleCloseFlyout}
            style={{ top: activeFlyout.top, left: activeFlyout.left - 12 }}
            className="fixed z-[100] hidden pl-3 md:block"
          >
            {activeFlyout.type === 'link' ? (
              <div
                className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-semibold shadow-xl backdrop-blur-xl ${
                  activeFlyout.accent === 'rose'
                    ? 'border-rose-200 bg-white/95 text-rose-700 dark:border-rose-900/50 dark:bg-slate-900/95 dark:text-rose-400'
                    : 'border-slate-200 bg-white/95 text-slate-800 dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-100'
                }`}
              >
                {activeFlyout.iconSpec && (
                  <MiniIconBadge
                    icon={activeFlyout.iconSpec.icon}
                    toneClass={activeFlyout.iconSpec.toneClass}
                    size="sm"
                  />
                )}
                <span>{activeFlyout.label}</span>
              </div>
            ) : (
              <div className="w-64 overflow-hidden rounded-2xl border border-slate-200/90 border-l-4 border-l-indigo-500 bg-white/95 py-2 shadow-2xl backdrop-blur-xl dark:border-slate-800 dark:border-l-indigo-400 dark:bg-slate-900/95">
                <div className="mb-1 flex items-center justify-between gap-2 border-b border-slate-100 px-3.5 py-2 dark:border-slate-800">
                  <span className="truncate text-[11px] font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
                    {activeFlyout.group.title}
                  </span>
                  {activeFlyout.iconSpec && (
                    <MiniIconBadge
                      icon={activeFlyout.iconSpec.icon}
                      toneClass={activeFlyout.iconSpec.toneClass}
                      size="sm"
                    />
                  )}
                </div>
                <div className="scrollbar-thin max-h-72 space-y-0.5 overflow-y-auto px-2 py-1">
                  {activeFlyout.group.filteredItems.map((item) => {
                    if (item.isNested) {
                      const nestedIconSpec = getGroupIconSpec(item.id);
                      return (
                        <div key={item.id || item.name} className="py-1">
                          <div className="flex items-center gap-1.5 px-2 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                            <MiniIconBadge
                              icon={nestedIconSpec.icon}
                              toneClass={nestedIconSpec.toneClass}
                              size="sm"
                            />
                            <span className="truncate">{stripLeadingEmoji(item.name)}</span>
                          </div>
                          {item.children.map((child) => {
                            const active = isItemActive(child.path);
                            const childIconSpec = getItemIconSpec(child.path);
                            return (
                              <Link
                                key={child.path}
                                to={child.path}
                                onClick={handleLinkClick}
                                className={`group/btn flex items-center gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                                  active
                                    ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-400'
                                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                                }`}
                              >
                                <MiniIconBadge
                                  icon={childIconSpec.icon}
                                  toneClass={childIconSpec.toneClass}
                                  size="sm"
                                  active={active}
                                />
                                <span className="truncate">{stripLeadingEmoji(child.name)}</span>
                              </Link>
                            );
                          })}
                        </div>
                      );
                    }

                    const active = isItemActive(item.path);
                    const itemIconSpec = getItemIconSpec(item.path);
                    const badgeCount = item.badgeKey ? getItemBadgeCount(item.badgeKey) : 0;
                    return (
                      <Link
                        key={item.path}
                        to={item.path}
                        onClick={handleLinkClick}
                        className={`group/btn flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-xs transition-colors ${
                          active
                            ? 'bg-indigo-50 font-semibold text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-400'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-200'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <MiniIconBadge
                            icon={itemIconSpec.icon}
                            toneClass={itemIconSpec.toneClass}
                            size="sm"
                            active={active}
                          />
                          <span className="truncate">{stripLeadingEmoji(item.name)}</span>
                        </span>
                        {badgeCount > 0 && (
                          <span
                            className={`ml-2 flex-shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold tabular-nums ${getCollapsedBadgeTone(
                              item.badgeKey
                            )}`}
                          >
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
    </MotionConfig>
  );
};

export default SidebarNav;
