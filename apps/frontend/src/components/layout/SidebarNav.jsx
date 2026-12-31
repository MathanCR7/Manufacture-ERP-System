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
  GripVertical,
  PencilLine,
  Archive,
} from 'lucide-react';
import {
  getGroupIconSpec,
  getStandaloneIconSpec,
  getItemIconSpec,
  stripLeadingEmoji,
} from './sidebarIcons';
import useCompanyStore from '@/app/store/companyStore';
import { fuzzyMatch } from '@/utils/fuzzySearch';
import {
  EMPTY_LAYOUT,
  MAX_SAVED_LAYOUTS,
  MAX_LABEL_LENGTH,
  cloneLayout,
  getItemKey,
  getNextDefaultLayoutName,
  reorderArray,
  getOrderMerged,
  getCustomLabel,
  isArchivedSection,
  isArchivedEntry,
  isArchivedItem,
  sanitizeLayoutForSave,
} from './sidebarLayoutUtils';
import { useUserSidebarLayouts } from './useUserSidebarLayouts';
import {
  SidebarSavedLayoutsList,
  SidebarStatusBanner,
  SidebarArchivedList,
} from './SidebarCustomizePanels';
import SidebarSaveLayoutModal from './SidebarSaveLayoutModal';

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

/**
 * Only two inline edit-mode item actions: Rename and Archive (no Hide option).
 */
const EditItemActions = ({ label, onRename, onArchive }) => (
  <span className="relative z-20 flex flex-shrink-0 items-center gap-0.5">
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onRename();
      }}
      title={`Rename "${label}"`}
      aria-label={`Rename ${label}`}
      className="rounded-md p-1 text-slate-400 transition-colors hover:bg-indigo-100 hover:text-indigo-600 dark:hover:bg-indigo-900/50 dark:hover:text-indigo-300"
    >
      <PencilLine className="h-3 w-3" />
    </button>
    <button
      type="button"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onArchive();
      }}
      title={`Archive "${label}"`}
      aria-label={`Archive ${label}`}
      className="rounded-md p-1 text-slate-400 transition-colors hover:bg-amber-100 hover:text-amber-700 dark:hover:bg-amber-950/60 dark:hover:text-amber-400"
    >
      <Archive className="h-3 w-3" />
    </button>
  </span>
);

const InlineRenameInput = ({ value, onCommit, onCancel }) => {
  const [text, setText] = useState(value);
  const inputRef = useRef(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const commit = () => {
    const trimmed = text.replace(/\s+/g, ' ').trim();
    if (trimmed) onCommit(trimmed.slice(0, MAX_LABEL_LENGTH));
    else onCancel();
  };

  return (
    <input
      ref={inputRef}
      type="text"
      value={text}
      maxLength={MAX_LABEL_LENGTH}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          commit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          onCancel();
        }
      }}
      onBlur={commit}
      className="relative z-20 min-w-0 flex-1 rounded-md border border-indigo-400 bg-white px-1.5 py-0.5 text-[12px] font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:bg-slate-800 dark:text-slate-100"
      aria-label="Rename menu item"
    />
  );
};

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
  roleFilteredMenuGroups = null,
  roleVisibility = null,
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

  // Persisted per-user layouts (PostgreSQL via Prisma /api/layouts)
  const {
    layouts: savedLayouts,
    activeLayoutId,
    defaultLayoutId,
    statusMessage,
    showStatus,
    clearStatus,
    switchActiveLayout,
    setDefaultLayout,
    createNewLayout,
    updateExistingLayout,
    deleteSavedLayout,
  } = useUserSidebarLayouts(true);

  const [isEditMode, setIsEditMode] = useState(false);
  const [editingLayoutId, setEditingLayoutId] = useState(null); // null = Default or creating new
  const [draftLayout, setDraftLayout] = useState(EMPTY_LAYOUT);
  const [renamingKey, setRenamingKey] = useState(null); // e.g. 'section:overview' | 'entry:assetManagement' | 'item:/asset-management/requests'
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [saveModalError, setSaveModalError] = useState('');
  const [savingLayout, setSavingLayout] = useState(false);
  const [dragInfo, setDragInfo] = useState(null); // { scope, parentId, id }
  const [dropTarget, setDropTarget] = useState(null); // { scope, parentId, id }

  const activeSavedLayout = useMemo(
    () => savedLayouts.find((l) => l.id === activeLayoutId) || null,
    [savedLayouts, activeLayoutId]
  );

  const effectiveLayout = isEditMode
    ? draftLayout
    : activeSavedLayout?.layout || EMPTY_LAYOUT;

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

  const activeFlyout =
    collapsed && flyout && flyout.pathname === location.pathname ? flyout : null;

  useEffect(() => () => clearCloseTimer(), [clearCloseTimer]);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !saveModalOpen && !renamingKey) {
        setFlyout(null);
        if (isMobileMenuOpen) setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isMobileMenuOpen, setIsMobileMenuOpen, saveModalOpen, renamingKey]);

  const handleLinkClick = useCallback(
    (e) => {
      if (isEditMode) {
        e?.preventDefault();
        return;
      }
      setFlyout(null);
      if (!isDesktop) setIsMobileMenuOpen(false);
    },
    [isDesktop, setIsMobileMenuOpen, isEditMode]
  );

  // Use pre-search role-filtered data when provided so renaming/archiving/searching work accurately
  const sourceGroups = roleFilteredMenuGroups || filteredMenuGroups;
  const sourceVisibility = roleVisibility || visibility;

  const layoutMap = useMemo(() => {
    const map = new Map();
    sidebarLayout.forEach((entry) => map.set(entry.id, entry));
    return map;
  }, [sidebarLayout]);

  const groupMap = useMemo(() => {
    const map = new Map();
    sourceGroups.forEach((g) => map.set(g.id, g));
    return map;
  }, [sourceGroups]);

  const standaloneDefs = useMemo(() => {
    const p = location.pathname;
    return {
      productionDashboard: {
        id: 'productionDashboard',
        label: 'Production Dashboard',
        to: '/dashboard/production',
        icon: LayoutDashboard,
        visible: Boolean(sourceVisibility.showProductionDashboard),
        active: p === '/dashboard/production',
        accent: 'indigo',
      },
      labDashboard: {
        id: 'labDashboard',
        label: 'Lab / Quality Control',
        to: '/dashboard/lab',
        icon: FlaskConical,
        visible: Boolean(sourceVisibility.showLabDashboard),
        active: p === '/dashboard/lab',
        accent: 'indigo',
      },
      inventoryDashboard: {
        id: 'inventoryDashboard',
        label: 'Inventory / Stock',
        to: '/dashboard/inventory',
        icon: Package,
        visible: Boolean(sourceVisibility.showInventoryDashboard),
        active: p === '/dashboard/inventory',
        accent: 'indigo',
      },
      dashboard: {
        id: 'dashboard',
        label: 'Dashboard',
        to: dashboardPath,
        icon: LayoutDashboard,
        visible: Boolean(sourceVisibility.showDashboard),
        active: p === dashboardPath,
        accent: 'indigo',
      },
      calendar: {
        id: 'calendar',
        label: 'Operations Calendar',
        to: '/calendar',
        icon: Calendar,
        visible: Boolean(sourceVisibility.showCalendar),
        active: p === '/calendar',
        accent: 'indigo',
      },
      notifications: {
        id: 'notifications',
        label: 'Notifications Center',
        to: '/notifications',
        icon: Bell,
        visible: Boolean(sourceVisibility.showNotifications),
        active: p === '/notifications',
        accent: 'indigo',
      },
    };
  }, [location.pathname, sourceVisibility, dashboardPath]);

  // Base canonical sections built from live ERP menu registry (before user reorder/rename/archive/search)
  const baseSections = useMemo(() => {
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

  // Apply user layout (section order, scoped entry order, scoped submenu order, renames, archive) + search
  const { sections, archivedDisplayItems } = useMemo(() => {
    const searchTrim = String(sidebarSearch || '').trim();
    const baseSecMap = new Map(baseSections.map((s) => [s.id, s]));
    const orderedSecIds = getOrderMerged(
      effectiveLayout.sectionOrder,
      baseSections.map((s) => s.id)
    );

    const archivedList = [];
    const builtSections = [];

    for (const secId of orderedSecIds) {
      const baseSec = baseSecMap.get(secId);
      if (!baseSec) continue;

      const secLabel = getCustomLabel(effectiveLayout, `section:${secId}`, baseSec.label);
      if (isArchivedSection(effectiveLayout, secId)) {
        archivedList.push({ kind: 'section', id: secId, label: secLabel });
        continue;
      }

      const baseEntryMap = new Map(
        baseSec.items.map((ent) => [ent.kind === 'link' ? ent.def.id : ent.group.id, ent])
      );
      const orderedEntryIds = getOrderMerged(
        effectiveLayout.sectionItemOrders?.[secId],
        [...baseEntryMap.keys()]
      );

      const visibleEntries = [];
      for (const entryId of orderedEntryIds) {
        const entry = baseEntryMap.get(entryId);
        if (!entry) continue;

        const baseEntryLabel = entry.kind === 'link' ? entry.def.label : entry.group.title;
        const entryLabel = getCustomLabel(effectiveLayout, `entry:${entryId}`, baseEntryLabel);

        if (isArchivedEntry(effectiveLayout, entryId)) {
          archivedList.push({ kind: 'entry', id: entryId, label: entryLabel });
          continue;
        }

        if (entry.kind === 'link') {
          if (!searchTrim || fuzzyMatch([entryLabel], searchTrim)) {
            visibleEntries.push({
              kind: 'link',
              def: { ...entry.def, label: entryLabel },
            });
          }
          continue;
        }

        // Group entry: reorder items strictly within this group, exclude archived items, apply renames
        const g = entry.group;
        const rawItems = g.filteredItems || [];
        const rawItemMap = new Map(rawItems.map((it) => [getItemKey(it), it]));
        const orderedChildKeys = getOrderMerged(
          effectiveLayout.groupChildOrders?.[g.id],
          [...rawItemMap.keys()]
        );

        const resolvedGroupItems = [];
        for (const itemKey of orderedChildKeys) {
          const item = rawItemMap.get(itemKey);
          if (!item) continue;
          const baseItemLabel = stripLeadingEmoji(item.name);
          const itemLabel = getCustomLabel(effectiveLayout, `item:${itemKey}`, baseItemLabel);

          if (isArchivedItem(effectiveLayout, itemKey)) {
            archivedList.push({ kind: 'item', id: itemKey, label: itemLabel });
            continue;
          }

          if (item.isNested) {
            const rawChildren = item.children || [];
            const rawChildMap = new Map(rawChildren.map((c) => [c.path, c]));
            const orderedNestedKeys = getOrderMerged(
              effectiveLayout.nestedChildOrders?.[item.id],
              [...rawChildMap.keys()]
            );
            const resolvedChildren = [];
            for (const subPath of orderedNestedKeys) {
              const child = rawChildMap.get(subPath);
              if (!child) continue;
              const baseSubLabel = stripLeadingEmoji(child.name);
              const subLabel = getCustomLabel(effectiveLayout, `item:${subPath}`, baseSubLabel);
              if (isArchivedItem(effectiveLayout, subPath)) {
                archivedList.push({ kind: 'item', id: subPath, label: subLabel });
                continue;
              }
              resolvedChildren.push({ ...child, displayName: subLabel });
            }
            if (resolvedChildren.length > 0 || isEditMode) {
              resolvedGroupItems.push({
                ...item,
                itemKey,
                displayName: itemLabel,
                children: resolvedChildren,
              });
            }
          } else {
            resolvedGroupItems.push({
              ...item,
              itemKey,
              displayName: itemLabel,
            });
          }
        }

        if (resolvedGroupItems.length === 0 && !isEditMode) continue;

        if (!searchTrim || isEditMode) {
          visibleEntries.push({
            kind: 'group',
            group: { ...g, title: entryLabel, filteredItems: resolvedGroupItems },
          });
          continue;
        }

        const groupMatches = fuzzyMatch([entryLabel], searchTrim);
        const matchedItems = resolvedGroupItems.filter((item) => {
          if (item.isNested) {
            return (
              fuzzyMatch([item.displayName], searchTrim) ||
              item.children?.some((c) => fuzzyMatch([c.displayName], searchTrim))
            );
          }
          return fuzzyMatch([item.displayName], searchTrim);
        });

        if (groupMatches) {
          visibleEntries.push({
            kind: 'group',
            group: { ...g, title: entryLabel, filteredItems: resolvedGroupItems, forceExpand: true },
          });
        } else if (matchedItems.length > 0) {
          visibleEntries.push({
            kind: 'group',
            group: { ...g, title: entryLabel, filteredItems: matchedItems, forceExpand: true },
          });
        }
      }

      if (visibleEntries.length > 0 || (isEditMode && !searchTrim)) {
        builtSections.push({
          id: secId,
          label: secLabel,
          items: visibleEntries,
        });
      }
    }

    return { sections: builtSections, archivedDisplayItems: archivedList };
  }, [baseSections, effectiveLayout, sidebarSearch, isEditMode]);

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

  // ── Layout Edit Mode Actions ──────────────────────────────────────────────
  const enterEditMode = useCallback(
    (layoutObj = null, targetId = null) => {
      const source = layoutObj ? cloneLayout(layoutObj) : cloneLayout(activeSavedLayout?.layout || EMPTY_LAYOUT);
      setDraftLayout(source);
      setEditingLayoutId(targetId !== null ? targetId : activeLayoutId);
      setIsEditMode(true);
      setRenamingKey(null);
      setSaveModalError('');
      setDragInfo(null);
      setDropTarget(null);
    },
    [activeSavedLayout, activeLayoutId]
  );

  const handleToggleEdit = useCallback(() => {
    if (isEditMode) {
      setIsEditMode(false);
      setRenamingKey(null);
      setDragInfo(null);
      setDropTarget(null);
      showStatus('Changes cancelled', 'info', 2500);
      return;
    }
    enterEditMode(activeSavedLayout?.layout || EMPTY_LAYOUT, activeLayoutId);
  }, [isEditMode, enterEditMode, activeSavedLayout, activeLayoutId, showStatus]);

  const handleLoadDefaultInEdit = useCallback(() => {
    setDraftLayout(cloneLayout(EMPTY_LAYOUT));
    setEditingLayoutId(activeLayoutId);
    setIsEditMode(true);
    setRenamingKey(null);
    setSaveModalError('');
    showStatus('Loaded default menu (not saved yet)', 'info', 3000);
  }, [activeLayoutId, showStatus]);

  const handleCancelEdit = useCallback(() => {
    setIsEditMode(false);
    setRenamingKey(null);
    setSaveModalOpen(false);
    setSaveModalError('');
    setDragInfo(null);
    setDropTarget(null);
    showStatus('Editing cancelled — unsaved changes discarded', 'info', 3000);
  }, [showStatus]);

  const handleEditSavedLayout = useCallback(
    (layoutId) => {
      if (isEditMode) return;
      const found = savedLayouts.find((l) => l.id === layoutId);
      if (!found) return;
      enterEditMode(found.layout, found.id);
    },
    [isEditMode, savedLayouts, enterEditMode]
  );

  const handleRenameCommit = useCallback((labelKey, nextText) => {
    setDraftLayout((prev) => ({
      ...prev,
      labels: { ...prev.labels, [labelKey]: nextText },
    }));
    setRenamingKey(null);
  }, []);

  const handleArchive = useCallback((kind, id) => {
    setDraftLayout((prev) => {
      const bucket = kind === 'section' ? 'sections' : kind === 'entry' ? 'entries' : 'items';
      const existing = prev.archived?.[bucket] || [];
      if (existing.includes(id)) return prev;
      return {
        ...prev,
        archived: {
          ...prev.archived,
          [bucket]: [...existing, id],
        },
      };
    });
    setRenamingKey(null);
  }, []);

  const handleRestore = useCallback(
    (kind, id) => {
      if (!isEditMode) {
        // Allow quick restore directly into edit mode so user can save changes explicitly
        const base = cloneLayout(activeSavedLayout?.layout || EMPTY_LAYOUT);
        const bucket = kind === 'section' ? 'sections' : kind === 'entry' ? 'entries' : 'items';
        base.archived = {
          ...base.archived,
          [bucket]: (base.archived?.[bucket] || []).filter((x) => x !== id),
        };
        setDraftLayout(base);
        setEditingLayoutId(activeLayoutId);
        setIsEditMode(true);
        showStatus('Restored item — click Save to keep changes', 'info', 3200);
        return;
      }
      setDraftLayout((prev) => {
        const bucket = kind === 'section' ? 'sections' : kind === 'entry' ? 'entries' : 'items';
        return {
          ...prev,
          archived: {
            ...prev.archived,
            [bucket]: (prev.archived?.[bucket] || []).filter((x) => x !== id),
          },
        };
      });
    },
    [isEditMode, activeSavedLayout, activeLayoutId, showStatus]
  );

  // Scoped Drag-and-Drop handlers (enforces strict parent boundary!)
  const startDrag = useCallback((e, scope, parentId, id) => {
    if (!isEditMode || collapsed) return;
    e.stopPropagation();
    const meta = { scope, parentId, id };
    setDragInfo(meta);
    try {
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', JSON.stringify(meta));
    } catch {
      // ignore synthetic drag errors
    }
  }, [isEditMode, collapsed]);

  const allowDrop = useCallback((e, scope, parentId, id) => {
    if (!dragInfo) return;
    if (dragInfo.scope !== scope || dragInfo.parentId !== parentId || dragInfo.id === id) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.dataTransfer.dropEffect = 'move';
    } catch {
      // ignore
    }
    if (!dropTarget || dropTarget.id !== id || dropTarget.scope !== scope || dropTarget.parentId !== parentId) {
      setDropTarget({ scope, parentId, id });
    }
  }, [dragInfo, dropTarget]);

  const handleDrop = useCallback((e, scope, parentId, targetId) => {
    e.preventDefault();
    e.stopPropagation();
    const active = dragInfo;
    setDragInfo(null);
    setDropTarget(null);
    if (!active || active.scope !== scope || active.parentId !== parentId || active.id === targetId) {
      return;
    }

    setDraftLayout((prev) => {
      if (scope === 'section') {
        const liveIds = baseSections.map((s) => s.id);
        const merged = getOrderMerged(prev.sectionOrder, liveIds);
        return { ...prev, sectionOrder: reorderArray(merged, active.id, targetId) };
      }
      if (scope === 'entry') {
        const sec = baseSections.find((s) => s.id === parentId);
        const liveIds = (sec?.items || []).map((it) => (it.kind === 'link' ? it.def.id : it.group.id));
        const merged = getOrderMerged(prev.sectionItemOrders?.[parentId], liveIds);
        return {
          ...prev,
          sectionItemOrders: {
            ...prev.sectionItemOrders,
            [parentId]: reorderArray(merged, active.id, targetId),
          },
        };
      }
      if (scope === 'item') {
        const grp = groupMap.get(parentId);
        const liveIds = (grp?.filteredItems || []).map((it) => getItemKey(it));
        const merged = getOrderMerged(prev.groupChildOrders?.[parentId], liveIds);
        return {
          ...prev,
          groupChildOrders: {
            ...prev.groupChildOrders,
            [parentId]: reorderArray(merged, active.id, targetId),
          },
        };
      }
      if (scope === 'nested') {
        let liveIds = [];
        for (const grp of groupMap.values()) {
          const foundNested = (grp.filteredItems || []).find((it) => it.isNested && it.id === parentId);
          if (foundNested) {
            liveIds = (foundNested.children || []).map((c) => c.path);
            break;
          }
        }
        const merged = getOrderMerged(prev.nestedChildOrders?.[parentId], liveIds);
        return {
          ...prev,
          nestedChildOrders: {
            ...prev.nestedChildOrders,
            [parentId]: reorderArray(merged, active.id, targetId),
          },
        };
      }
      return prev;
    });
  }, [dragInfo, baseSections, groupMap]);

  const endDrag = useCallback(() => {
    setDragInfo(null);
    setDropTarget(null);
  }, []);

  const handleOpenSaveModal = useCallback(() => {
    setSaveModalError('');
    setSaveModalOpen(true);
  }, []);

  const handleSavePrimary = useCallback(async (rawName, setDefault = false) => {
    setSavingLayout(true);
    setSaveModalError('');
    const payload = sanitizeLayoutForSave(draftLayout, baseSections, groupMap);
    try {
      const result = editingLayoutId
        ? await updateExistingLayout(
            editingLayoutId,
            rawName || savedLayouts.find((l) => l.id === editingLayoutId)?.name || '',
            payload,
            { setDefault: Boolean(setDefault) }
          )
        : await createNewLayout(rawName, payload, { setDefault: Boolean(setDefault) });

      if (!result.ok) {
        setSaveModalError(result.error || 'Save failed.');
        return;
      }
      setSaveModalOpen(false);
      setIsEditMode(false);
      setRenamingKey(null);
      setDragInfo(null);
      setDropTarget(null);
    } finally {
      setSavingLayout(false);
    }
  }, [draftLayout, baseSections, groupMap, editingLayoutId, savedLayouts, updateExistingLayout, createNewLayout]);

  const handleSaveAsNew = useCallback(async (rawName, setDefault = false) => {
    setSavingLayout(true);
    setSaveModalError('');
    const payload = sanitizeLayoutForSave(draftLayout, baseSections, groupMap);
    try {
      const result = await createNewLayout(rawName, payload, { setDefault: Boolean(setDefault) });
      if (!result.ok) {
        setSaveModalError(result.error || 'Save failed.');
        return;
      }
      setSaveModalOpen(false);
      setIsEditMode(false);
      setRenamingKey(null);
      setDragInfo(null);
      setDropTarget(null);
    } finally {
      setSavingLayout(false);
    }
  }, [draftLayout, baseSections, groupMap, createNewLayout]);

  const editingLayoutObj = useMemo(
    () => (editingLayoutId ? savedLayouts.find((l) => l.id === editingLayoutId) || null : null),
    [editingLayoutId, savedLayouts]
  );

  const defaultLayoutObj = useMemo(
    () => (defaultLayoutId ? savedLayouts.find((l) => l.id === defaultLayoutId) || null : null),
    [defaultLayoutId, savedLayouts]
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

      {/* Main Sidebar Container (Preserves Exact Existing Visual Layout) */}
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

        {/* Saved Layouts List & Right-Aligned Customization Icon Toolbar (Expanded / Mobile Drawer Only) */}
        {!collapsed && (
          <SidebarSavedLayoutsList
            layouts={savedLayouts}
            activeLayoutId={activeLayoutId}
            defaultLayoutId={defaultLayoutId}
            isEditMode={isEditMode}
            onSelectLayout={switchActiveLayout}
            onSetDefaultLayout={setDefaultLayout}
            onEditLayout={handleEditSavedLayout}
            onDeleteLayout={deleteSavedLayout}
            onToggleEdit={handleToggleEdit}
            onLoadDefault={handleLoadDefaultInEdit}
            onOpenSave={handleOpenSaveModal}
            onCancelEdit={handleCancelEdit}
          />
        )}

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
              <div className="px-3 pb-2 pt-2.5">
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
          className="scrollbar-thin flex-1 overflow-y-auto overflow-x-hidden scroll-smooth px-2.5 pb-4 pt-1.5"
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
            sections.map((section, sectionIdx) => {
              const secDropActive =
                dropTarget?.scope === 'section' && dropTarget?.id === section.id;
              const secRenameKey = `section:${section.id}`;

              return (
                <div
                  key={section.id}
                  draggable={isEditMode && !collapsed && renamingKey !== secRenameKey}
                  onDragStart={(e) => startDrag(e, 'section', 'root', section.id)}
                  onDragOver={(e) => allowDrop(e, 'section', 'root', section.id)}
                  onDrop={(e) => handleDrop(e, 'section', 'root', section.id)}
                  onDragEnd={endDrag}
                  className={`${
                    sectionIdx > 0
                      ? collapsed
                        ? 'mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80'
                        : 'mt-4'
                      : ''
                  } ${
                    secDropActive
                      ? 'rounded-xl ring-2 ring-dashed ring-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/25'
                      : ''
                  }`}
                >
                  {/* Uppercase Section Header */}
                  {!collapsed && (
                    <div
                      className={`mb-1.5 flex items-center justify-between gap-1 px-2 ${
                        isEditMode ? 'rounded-lg bg-slate-50/80 py-1 dark:bg-slate-800/40' : 'px-3'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-1">
                        {isEditMode && (
                          <GripVertical
                            className="h-3.5 w-3.5 flex-shrink-0 cursor-grab text-slate-400 active:cursor-grabbing"
                            aria-hidden="true"
                          />
                        )}
                        {isEditMode && renamingKey === secRenameKey ? (
                          <InlineRenameInput
                            value={section.label}
                            onCommit={(next) => handleRenameCommit(secRenameKey, next)}
                            onCancel={() => setRenamingKey(null)}
                          />
                        ) : (
                          <span className="truncate text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">
                            {section.label}
                          </span>
                        )}
                      </div>
                      {isEditMode && renamingKey !== secRenameKey && (
                        <EditItemActions
                          label={section.label}
                          onRename={() => setRenamingKey(secRenameKey)}
                          onArchive={() => handleArchive('section', section.id)}
                        />
                      )}
                    </div>
                  )}

                  <div className="space-y-1">
                    {section.items.map((entry) => {
                      if (entry.kind === 'link') {
                        const { def } = entry;
                        const iconSpec = getStandaloneIconSpec(def.id, def.icon);
                        const isRose = def.accent === 'rose';
                        const ownPill = primaryPillKey === `link:${def.id}`;
                        const entryRenameKey = `entry:${def.id}`;
                        const entryDropActive =
                          dropTarget?.scope === 'entry' &&
                          dropTarget?.parentId === section.id &&
                          dropTarget?.id === def.id;

                        return (
                          <div
                            key={def.id}
                            draggable={isEditMode && !collapsed && renamingKey !== entryRenameKey}
                            onDragStart={(e) => startDrag(e, 'entry', section.id, def.id)}
                            onDragOver={(e) => allowDrop(e, 'entry', section.id, def.id)}
                            onDrop={(e) => handleDrop(e, 'entry', section.id, def.id)}
                            onDragEnd={endDrag}
                            className={`relative flex ${collapsed ? 'justify-center' : ''} ${
                              entryDropActive
                                ? 'rounded-xl ring-2 ring-dashed ring-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/30'
                                : ''
                            }`}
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
                              whileHover={collapsed ? { scale: 1.06 } : isEditMode ? undefined : { x: 2 }}
                              whileTap={isEditMode ? undefined : { scale: 0.97 }}
                              transition={{ duration: 0.16, ease: ACCORDION_EASE }}
                              className={collapsed ? 'w-11' : 'w-full'}
                            >
                              <Link
                                to={def.to}
                                onClick={handleLinkClick}
                                aria-current={def.active ? 'page' : undefined}
                                className={`group/btn relative flex items-center rounded-xl transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                                  collapsed ? 'h-11 w-11 justify-center' : 'w-full gap-2 px-2.5 py-2'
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

                                {isEditMode && !collapsed && (
                                  <GripVertical
                                    className="relative z-10 h-3.5 w-3.5 flex-shrink-0 cursor-grab text-slate-400 active:cursor-grabbing"
                                    aria-hidden="true"
                                  />
                                )}

                                <MiniIconBadge
                                  icon={iconSpec.icon}
                                  toneClass={iconSpec.toneClass}
                                  size={collapsed ? 'md' : 'top'}
                                  active={def.active}
                                />

                                {!collapsed &&
                                  (isEditMode && renamingKey === entryRenameKey ? (
                                    <InlineRenameInput
                                      value={def.label}
                                      onCommit={(next) => handleRenameCommit(entryRenameKey, next)}
                                      onCancel={() => setRenamingKey(null)}
                                    />
                                  ) : (
                                    <span className="relative z-10 flex-1 truncate text-left text-[13px] font-medium">
                                      {def.label}
                                    </span>
                                  ))}

                                {isEditMode && !collapsed && renamingKey !== entryRenameKey && (
                                  <EditItemActions
                                    label={def.label}
                                    onRename={() => setRenamingKey(entryRenameKey)}
                                    onArchive={() => handleArchive('entry', def.id)}
                                  />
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
                      const groupRenameKey = `entry:${group.id}`;
                      const groupDropActive =
                        dropTarget?.scope === 'entry' &&
                        dropTarget?.parentId === section.id &&
                        dropTarget?.id === group.id;

                      return (
                        <div
                          key={group.id}
                          draggable={isEditMode && !collapsed && renamingKey !== groupRenameKey}
                          onDragStart={(e) => startDrag(e, 'entry', section.id, group.id)}
                          onDragOver={(e) => allowDrop(e, 'entry', section.id, group.id)}
                          onDrop={(e) => handleDrop(e, 'entry', section.id, group.id)}
                          onDragEnd={endDrag}
                          className={`relative flex w-full flex-col ${collapsed ? 'items-center' : ''} ${
                            groupDropActive
                              ? 'rounded-xl ring-2 ring-dashed ring-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/30'
                              : ''
                          }`}
                          onMouseEnter={(e) =>
                            openFlyout({ type: 'group', group, iconSpec: groupIconSpec }, e.currentTarget)
                          }
                          onMouseLeave={scheduleCloseFlyout}
                        >
                          {/* Group Accordion Trigger (Drag moves ENTIRE group + all its submenus!) */}
                          <motion.button
                            type="button"
                            whileHover={collapsed ? { scale: 1.06 } : isEditMode ? undefined : { x: 1.5 }}
                            whileTap={isEditMode ? undefined : { scale: 0.98 }}
                            transition={{ duration: 0.16, ease: ACCORDION_EASE }}
                            onClick={() => {
                              if (isEditMode && renamingKey === groupRenameKey) return;
                              if (collapsed) {
                                setIsSidebarCollapsed(false);
                                setExpandedGroups({ [group.id]: true });
                              } else {
                                toggleGroup(group.id);
                              }
                            }}
                            aria-expanded={collapsed ? undefined : isExpanded}
                            className={`group/btn relative flex items-center rounded-xl border transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                              collapsed ? 'h-11 w-11 justify-center' : 'w-full gap-2 px-2.5 py-2'
                            } ${
                              hasActiveChild
                                ? 'border-indigo-100 bg-indigo-50/90 text-indigo-700 shadow-sm dark:border-indigo-900/40 dark:bg-indigo-500/10 dark:text-indigo-400'
                                : isExpanded && !collapsed
                                ? 'border-slate-200/70 bg-slate-100/80 text-slate-900 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-100'
                                : 'border-transparent text-slate-600 hover:bg-slate-100/80 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-200'
                            }`}
                          >
                            {isEditMode && !collapsed && (
                              <GripVertical
                                className="h-3.5 w-3.5 flex-shrink-0 cursor-grab text-slate-400 active:cursor-grabbing"
                                aria-hidden="true"
                              />
                            )}

                            <MiniIconBadge
                              icon={groupIconSpec.icon}
                              toneClass={groupIconSpec.toneClass}
                              size={collapsed ? 'md' : 'top'}
                              active={hasActiveChild || isExpanded}
                            />

                            {!collapsed && (
                              <>
                                {isEditMode && renamingKey === groupRenameKey ? (
                                  <InlineRenameInput
                                    value={group.title}
                                    onCommit={(next) => handleRenameCommit(groupRenameKey, next)}
                                    onCancel={() => setRenamingKey(null)}
                                  />
                                ) : (
                                  <span
                                    className={`flex-1 truncate text-left text-[13px] ${
                                      hasActiveChild || isExpanded ? 'font-semibold' : 'font-medium'
                                    }`}
                                  >
                                    {group.title}
                                  </span>
                                )}

                                {isEditMode && renamingKey !== groupRenameKey && (
                                  <EditItemActions
                                    label={group.title}
                                    onRename={() => setRenamingKey(groupRenameKey)}
                                    onArchive={() => handleArchive('entry', group.id)}
                                  />
                                )}

                                {!isEditMode && (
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
                                )}

                                <AnimatedPlusMinus expanded={isExpanded} active={hasActiveChild} />
                              </>
                            )}

                            {collapsed && hasActiveChild && (
                              <span className="absolute -right-0.5 top-1/2 h-4 w-1 -translate-y-1/2 rounded-full bg-indigo-600 dark:bg-indigo-400" />
                            )}

                            {collapsed && groupBadgeCount > 0 && (
                              <motion.span
                                {...BADGE_POP}
                                className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-indigo-600 px-1 text-[9px] font-extrabold tabular-nums text-white ring-2 ring-white dark:bg-indigo-500 dark:ring-slate-900"
                              >
                                {groupBadgeCount > 99 ? '99+' : groupBadgeCount}
                              </motion.span>
                            )}
                          </motion.button>

                          {/* Smooth Animated Accordion Children (Scoped drag-and-drop ONLY within THIS group!) */}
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
                                    const itemKey = item.itemKey || getItemKey(item);
                                    const itemDisplayName = item.displayName || stripLeadingEmoji(item.name);
                                    const itemRenameKey = `item:${itemKey}`;
                                    const itemDropActive =
                                      dropTarget?.scope === 'item' &&
                                      dropTarget?.parentId === group.id &&
                                      dropTarget?.id === itemKey;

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
                                          draggable={isEditMode && renamingKey !== itemRenameKey}
                                          onDragStart={(e) => startDrag(e, 'item', group.id, itemKey)}
                                          onDragOver={(e) => allowDrop(e, 'item', group.id, itemKey)}
                                          onDrop={(e) => handleDrop(e, 'item', group.id, itemKey)}
                                          onDragEnd={endDrag}
                                          initial={{ opacity: 0, x: -6 }}
                                          animate={{ opacity: 1, x: 0 }}
                                          transition={{
                                            duration: 0.18,
                                            delay: Math.min(idx * 0.025, 0.16),
                                            ease: ACCORDION_EASE,
                                          }}
                                          className={`my-1 ${
                                            itemDropActive
                                              ? 'rounded-xl ring-2 ring-dashed ring-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/30'
                                              : ''
                                          }`}
                                        >
                                          <button
                                            type="button"
                                            onClick={() => {
                                              if (isEditMode && renamingKey === itemRenameKey) return;
                                              setExpandedNestedItems((prev) => ({
                                                ...prev,
                                                [item.id]: !expandedNestedItems[item.id],
                                              }));
                                            }}
                                            aria-expanded={isNestedOpen}
                                            className={`group/btn flex w-full items-center justify-between gap-1 rounded-xl px-2 py-1.5 text-xs font-semibold transition-colors duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
                                              isChildActive
                                                ? 'border border-indigo-200 bg-gradient-to-r from-indigo-50 to-violet-50 text-indigo-700 shadow-sm dark:border-indigo-800/80 dark:from-indigo-950/60 dark:to-violet-950/40 dark:text-indigo-300'
                                                : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800/80'
                                            }`}
                                          >
                                            <span className="flex min-w-0 flex-1 items-center gap-1.5">
                                              {isEditMode && (
                                                <GripVertical
                                                  className="h-3 w-3 flex-shrink-0 cursor-grab text-slate-400 active:cursor-grabbing"
                                                  aria-hidden="true"
                                                />
                                              )}
                                              <MiniIconBadge
                                                icon={nestedIconSpec.icon}
                                                toneClass={nestedIconSpec.toneClass}
                                                size="sm"
                                                active={isChildActive || isNestedOpen}
                                              />
                                              {isEditMode && renamingKey === itemRenameKey ? (
                                                <InlineRenameInput
                                                  value={itemDisplayName}
                                                  onCommit={(next) => handleRenameCommit(itemRenameKey, next)}
                                                  onCancel={() => setRenamingKey(null)}
                                                />
                                              ) : (
                                                <span className="truncate">{itemDisplayName}</span>
                                              )}
                                              {isChildActive && !isEditMode && (
                                                <span className="h-1.5 w-1.5 flex-shrink-0 rounded-full bg-indigo-500 animate-pulse" />
                                              )}
                                            </span>
                                            {isEditMode && renamingKey !== itemRenameKey && (
                                              <EditItemActions
                                                label={itemDisplayName}
                                                onRename={() => setRenamingKey(itemRenameKey)}
                                                onArchive={() => handleArchive('item', itemKey)}
                                              />
                                            )}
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
                                                    const childDisplayName =
                                                      child.displayName || stripLeadingEmoji(child.name);
                                                    const childRenameKey = `item:${child.path}`;
                                                    const ownChildPill =
                                                      primaryPillKey === `nested:${group.id}:${child.path}`;
                                                    const childDropActive =
                                                      dropTarget?.scope === 'nested' &&
                                                      dropTarget?.parentId === item.id &&
                                                      dropTarget?.id === child.path;

                                                    return (
                                                      <motion.div
                                                        key={child.path}
                                                        draggable={isEditMode && renamingKey !== childRenameKey}
                                                        onDragStart={(e) => startDrag(e, 'nested', item.id, child.path)}
                                                        onDragOver={(e) => allowDrop(e, 'nested', item.id, child.path)}
                                                        onDrop={(e) => handleDrop(e, 'nested', item.id, child.path)}
                                                        onDragEnd={endDrag}
                                                        initial={{ opacity: 0, x: -6 }}
                                                        animate={{ opacity: 1, x: 0 }}
                                                        transition={{
                                                          duration: 0.16,
                                                          delay: Math.min(cIdx * 0.03, 0.12),
                                                          ease: ACCORDION_EASE,
                                                        }}
                                                        whileHover={isEditMode ? undefined : { x: 2 }}
                                                        className={
                                                          childDropActive
                                                            ? 'rounded-lg ring-2 ring-dashed ring-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/30'
                                                            : ''
                                                        }
                                                      >
                                                        <Link
                                                          to={child.path}
                                                          onClick={handleLinkClick}
                                                          aria-current={childActive ? 'page' : undefined}
                                                          className={`group/btn relative flex items-center justify-between gap-1.5 rounded-lg px-2 py-1.5 text-xs transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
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
                                                          <span className="relative z-10 flex min-w-0 flex-1 items-center gap-1.5">
                                                            {isEditMode && (
                                                              <GripVertical
                                                                className="h-3 w-3 flex-shrink-0 cursor-grab text-slate-400 active:cursor-grabbing"
                                                                aria-hidden="true"
                                                              />
                                                            )}
                                                            <MiniIconBadge
                                                              icon={childIconSpec.icon}
                                                              toneClass={childIconSpec.toneClass}
                                                              size="sm"
                                                              active={childActive}
                                                            />
                                                            {isEditMode && renamingKey === childRenameKey ? (
                                                              <InlineRenameInput
                                                                value={childDisplayName}
                                                                onCommit={(next) =>
                                                                  handleRenameCommit(childRenameKey, next)
                                                                }
                                                                onCancel={() => setRenamingKey(null)}
                                                              />
                                                            ) : (
                                                              <span className="truncate">{childDisplayName}</span>
                                                            )}
                                                          </span>
                                                          {isEditMode && renamingKey !== childRenameKey && (
                                                            <EditItemActions
                                                              label={childDisplayName}
                                                              onRename={() => setRenamingKey(childRenameKey)}
                                                              onArchive={() => handleArchive('item', child.path)}
                                                            />
                                                          )}
                                                          {!isEditMode && childActive && (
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
                                        draggable={isEditMode && renamingKey !== itemRenameKey}
                                        onDragStart={(e) => startDrag(e, 'item', group.id, itemKey)}
                                        onDragOver={(e) => allowDrop(e, 'item', group.id, itemKey)}
                                        onDrop={(e) => handleDrop(e, 'item', group.id, itemKey)}
                                        onDragEnd={endDrag}
                                        initial={{ opacity: 0, x: -6 }}
                                        animate={{ opacity: 1, x: 0 }}
                                        transition={{
                                          duration: 0.18,
                                          delay: Math.min(idx * 0.022, 0.18),
                                          ease: ACCORDION_EASE,
                                        }}
                                        whileHover={isEditMode ? undefined : { x: 2 }}
                                        whileTap={isEditMode ? undefined : { scale: 0.985 }}
                                        className={`relative ${
                                          itemDropActive
                                            ? 'rounded-xl ring-2 ring-dashed ring-indigo-400 bg-indigo-50/40 dark:bg-indigo-950/30'
                                            : ''
                                        }`}
                                      >
                                        <Link
                                          to={item.path}
                                          onClick={handleLinkClick}
                                          aria-current={active ? 'page' : undefined}
                                          className={`group/btn relative flex items-center justify-between gap-1.5 rounded-xl px-2 py-1.5 text-[12.5px] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 ${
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

                                          <span className="relative z-10 flex min-w-0 flex-1 items-center gap-1.5">
                                            {isEditMode && (
                                              <GripVertical
                                                className="h-3 w-3 flex-shrink-0 cursor-grab text-slate-400 active:cursor-grabbing"
                                                aria-hidden="true"
                                              />
                                            )}
                                            <MiniIconBadge
                                              icon={itemIconSpec.icon}
                                              toneClass={itemIconSpec.toneClass}
                                              size="sm"
                                              active={active}
                                            />
                                            {isEditMode && renamingKey === itemRenameKey ? (
                                              <InlineRenameInput
                                                value={itemDisplayName}
                                                onCommit={(next) => handleRenameCommit(itemRenameKey, next)}
                                                onCancel={() => setRenamingKey(null)}
                                              />
                                            ) : (
                                              <span className="truncate">{itemDisplayName}</span>
                                            )}
                                          </span>

                                          {isEditMode && renamingKey !== itemRenameKey && (
                                            <EditItemActions
                                              label={itemDisplayName}
                                              onRename={() => setRenamingKey(itemRenameKey)}
                                              onArchive={() => handleArchive('item', itemKey)}
                                            />
                                          )}

                                          {!isEditMode && (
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
                                          )}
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
              );
            })
          )}
        </nav>

        {/* Status Message & Archived Items Tray (Expanded / Mobile Drawer Only) */}
        {!collapsed && (
          <>
            <SidebarStatusBanner message={statusMessage} onDismiss={clearStatus} />
            <SidebarArchivedList items={archivedDisplayItems} onRestore={handleRestore} />
          </>
        )}
      </aside>

      {/* Save Layout Popup Modal */}
      <SidebarSaveLayoutModal
        open={saveModalOpen}
        onClose={() => {
          if (!savingLayout) {
            setSaveModalOpen(false);
            setSaveModalError('');
          }
        }}
        initialName={editingLayoutObj?.name || ''}
        initialIsDefault={Boolean(editingLayoutObj?.isDefault)}
        currentDefaultName={defaultLayoutObj?.name || null}
        suggestedName={getNextDefaultLayoutName(savedLayouts)}
        editingExisting={Boolean(editingLayoutObj)}
        savedCount={savedLayouts.length}
        maxLayouts={MAX_SAVED_LAYOUTS}
        saving={savingLayout}
        errorMessage={saveModalError}
        onSave={handleSavePrimary}
        onSaveAsNew={handleSaveAsNew}
      />

      {/* Fixed-Position Collapsed Desktop Flyout / Tooltip */}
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
                            <span className="truncate">{item.displayName || stripLeadingEmoji(item.name)}</span>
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
                                <span className="truncate">{child.displayName || stripLeadingEmoji(child.name)}</span>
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
                          <span className="truncate">{item.displayName || stripLeadingEmoji(item.name)}</span>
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
