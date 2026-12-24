import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Bell, Check, CheckSquare, Square, Search, ArrowRight, Eye, CheckCircle2,
  FileText, Truck, FlaskConical, Activity, AlertTriangle, Package, ShoppingCart,
  Wallet, Globe, Users, Settings, ShieldCheck, ShieldAlert, X, Clock, Loader2,
} from 'lucide-react';
import {
  format, startOfDay, endOfDay, subDays, startOfWeek, endOfWeek,
  startOfMonth, endOfMonth, startOfQuarter, endOfQuarter, startOfYear, endOfYear,
} from 'date-fns';
import { api } from '@/lib/axios';
import { useNavigate } from 'react-router-dom';
import useAuthStore from '@/app/store/authStore';
import { Pagination } from '@/components/ui/Pagination';
import { SearchableSelect } from '@/components/ui/SearchableSelect';
import { SortSelect } from '@/components/ui/SortSelect';
import DateRangeFilter from '@/components/reports/DateRangeFilter';
import { useAutoRefresh } from '@/hooks/useAutoRefresh';
import {
  isVisibleToRole,
  NOTIFICATION_PHASE_COLORS as PhaseColors,
  getNotificationTargetUrl,
} from '@/config/notifications.config';

const CATEGORIES = [
  { value: 'ALL', label: 'All Categories' },
  { value: 'SECURITY', label: 'Security Alerts' },
  { value: 'HRM', label: 'HRM & Leave' },
  { value: 'PRODUCTION', label: 'Production & QC' },
  { value: 'SALES', label: 'Sales & Billing' },
  { value: 'FINANCE', label: 'Finance & Banking' },
  { value: 'CUSTOMER_PORTAL', label: 'Customer Portal' },
  { value: 'PARTIES', label: 'Parties & Directory' },
  { value: 'ITEM_SETUP', label: 'Item Setup & Tax' },
  { value: 'PO', label: 'Purchase Orders' },
  { value: 'GRN', label: 'GRN Receipts' },
  { value: 'LAB', label: 'Lab Quality' },
  { value: 'ASSET', label: 'Asset Management' },
  { value: 'ALERTS', label: 'Inventory Alerts' },
  { value: 'ADMIN', label: 'Admin & System' },
];

const SORT_OPTIONS = [
  { value: 'eventAt:desc', label: 'Sort: Newest first' },
  { value: 'eventAt:asc', label: 'Sort: Oldest first' },
  { value: 'type:asc', label: 'Sort: Type (A → Z)' },
  { value: 'senderRole:asc', label: 'Sort: Sender (A → Z)' },
  { value: 'status:asc', label: 'Sort: Unread first' },
  { value: 'status:desc', label: 'Sort: Read first' },
];

const PAGE_SIZE_OPTIONS = [10, 15, 25, 50, 100];

const DATE_PRESET_LABELS = {
  all: 'All Time',
  today: 'Today',
  yesterday: 'Yesterday',
  this_week: 'This Week',
  last_week: 'Last Week',
  this_month: 'This Month',
  last_month: 'Last Month',
  this_quarter: 'This Quarter',
  this_year: 'This Year',
  custom: 'Custom',
};

const SOURCE_BADGES = {
  MARK_READ: { label: 'Marked Read', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30' },
  VIEW_DETAILS: { label: 'Opened Details', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30' },
  MARK_ALL: { label: 'Mark All Read', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30' },
  LEGACY: { label: 'Seen (Legacy)', cls: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
};

function computeDateBounds(range) {
  const preset = range?.preset || 'all';
  if (preset === 'all') return { dateFrom: '', dateTo: '' };
  if (preset === 'custom') return { dateFrom: range?.startDate || '', dateTo: range?.endDate || '' };
  const now = new Date();
  let from = now;
  let to = now;
  switch (preset) {
    case 'today': from = startOfDay(now); to = endOfDay(now); break;
    case 'yesterday': { const y = subDays(now, 1); from = startOfDay(y); to = endOfDay(y); break; }
    case 'this_week': from = startOfWeek(now, { weekStartsOn: 1 }); to = endOfWeek(now, { weekStartsOn: 1 }); break;
    case 'last_week': {
      const lw = subDays(startOfWeek(now, { weekStartsOn: 1 }), 1);
      from = startOfWeek(lw, { weekStartsOn: 1 }); to = endOfWeek(lw, { weekStartsOn: 1 }); break;
    }
    case 'this_month': from = startOfMonth(now); to = endOfMonth(now); break;
    case 'last_month': { const lm = subDays(startOfMonth(now), 1); from = startOfMonth(lm); to = endOfMonth(lm); break; }
    case 'this_quarter': from = startOfQuarter(now); to = endOfQuarter(now); break;
    case 'this_year': from = startOfYear(now); to = endOfYear(now); break;
    default: return { dateFrom: '', dateTo: '' };
  }
  return { dateFrom: format(from, 'yyyy-MM-dd'), dateTo: format(to, 'yyyy-MM-dd') };
}

const getCategoryIcon = (type = '') => {
  if (type === 'SECURITY_ALERT') return <ShieldAlert className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />;
  if (type === 'UPCOMING_DELIVERY') return <Truck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />;
  if (type.startsWith('PO_') || type.startsWith('QUOTATION_') || type.startsWith('PURCHASE_RETURN_')) return <FileText className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />;
  if (type.startsWith('GRN_') || type.startsWith('FINAL_QTY_')) return <Truck className="w-3.5 h-3.5 text-cyan-600 dark:text-cyan-400" />;
  if (type.startsWith('LAB_')) return <FlaskConical className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
  if (type.startsWith('PRODUCTION_') || type.startsWith('QC_') || type === 'STOCK_REPRODUCTION') return <Activity className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />;
  if (type.startsWith('SALES_')) return <ShoppingCart className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />;
  if (type.startsWith('EXPENSE_') || type.startsWith('PAYMENT_') || type.startsWith('BANK_')) return <Wallet className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />;
  if (type.startsWith('CUSTOMER_PORTAL_')) return <Globe className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />;
  if (type.startsWith('PARTY_')) return <Users className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />;
  if (type === 'ITEM_SETUP_UPDATED' || type === 'PRODUCT_UPDATED' || type === 'TAX_SETTINGS_UPDATED' || type.includes('_STOCK_ADJUSTED')) return <Settings className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />;
  if (type.startsWith('ASSET_')) return <Package className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />;
  if (type.startsWith('USER_') || type === 'PASSWORD_CHANGE_REQUEST' || type.startsWith('ATTENDANCE_') || type.startsWith('LEAVE_') || type.startsWith('HRM_') || type.startsWith('COMPANY_REQ_') || type.startsWith('SYSTEM_')) return <ShieldCheck className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />;
  if (type.includes('STOCK_') || type.includes('LOW_STOCK') || type.includes('REORDER') || type.includes('VARIANCE') || type.includes('WASTE')) return <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />;
  return <Bell className="w-3.5 h-3.5 text-slate-500" />;
};

const relativeTime = (dateStr) => {
  if (!dateStr) return '';
  const diffMs = Date.now() - new Date(dateStr).getTime();
  const mins = Math.floor(diffMs / 60000);
  const hrs = Math.floor(mins / 60);
  const days = Math.floor(hrs / 24);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  if (hrs < 24) return `${hrs}h ago`;
  return `${days}d ago`;
};

const initialsOf = (name = '') => {
  const parts = String(name || 'U').trim().split(/\s+/).filter(Boolean);
  return (parts.slice(0, 2).map((p) => p[0]).join('') || 'U').toUpperCase();
};

/* ── Admin-Only Seen Timeline Modal ── */
function NotificationViewsModal({ open, loading, data, error, onClose }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const notif = data?.notification;
  const summary = data?.summary || { uniqueViewers: 0, totalViews: 0 };
  const views = data?.views || [];

  return (
    <div
      className="fixed inset-0 z-[1200] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-2 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88vh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/70 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-indigo-50 dark:bg-indigo-500/20 border border-indigo-200/70 dark:border-indigo-500/30 flex items-center justify-center shrink-0">
              <Eye className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-slate-900 dark:text-white truncate">
                Notification Seen Timeline
              </h2>
              {notif?.eventAt && (
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400 font-mono truncate">
                  Sent {format(new Date(notif.eventAt), 'dd MMM yyyy, hh:mm:ss a')} · By {notif.senderName || notif.senderRole}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close timeline"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-3.5">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center text-slate-400 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-600" />
              <span className="text-xs font-semibold">Loading viewer timeline…</span>
            </div>
          ) : error ? (
            <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-semibold">
              {error}
            </div>
          ) : (
            <>
              {/* Notification Snapshot */}
              {notif && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`text-[9.5px] font-bold px-2 py-0.5 rounded-full border uppercase ${PhaseColors[notif.type] || 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                      {notif.type.replace(/_/g, ' ')}
                    </span>
                    <span className="text-[10px] font-semibold text-slate-400 font-mono">
                      {notif.referenceType}: {notif.referenceId}
                    </span>
                  </div>
                  <p className="text-xs font-medium text-slate-800 dark:text-slate-100 leading-relaxed break-words">
                    {notif.message}
                  </p>
                  <div className="flex flex-wrap items-center gap-1 pt-0.5">
                    <span className="text-[9.5px] font-bold uppercase text-slate-400 mr-1">Target Roles:</span>
                    {(notif.recipientRoles || []).map((r) => (
                      <span key={r} className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[9px] font-bold text-slate-600 dark:text-slate-300 uppercase">
                        {r.replace(/_/g, ' ')}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Summary Strip */}
              <div className="grid grid-cols-3 gap-2">
                <div className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/70 dark:border-indigo-800/40 text-center">
                  <div className="text-[9.5px] font-bold uppercase text-indigo-600 dark:text-indigo-400">Unique Viewers</div>
                  <div className="text-lg font-extrabold text-indigo-900 dark:text-indigo-200">{summary.uniqueViewers}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200/70 dark:border-emerald-800/40 text-center">
                  <div className="text-[9.5px] font-bold uppercase text-emerald-600 dark:text-emerald-400">Total Opens</div>
                  <div className="text-lg font-extrabold text-emerald-900 dark:text-emerald-200">{summary.totalViews}</div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-center">
                  <div className="text-[9.5px] font-bold uppercase text-slate-500 dark:text-slate-400">Last Seen</div>
                  <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100 mt-1">
                    {summary.lastSeenAt ? relativeTime(summary.lastSeenAt) : 'Not yet'}
                  </div>
                </div>
              </div>

              {/* Vertical Timeline */}
              {views.length === 0 ? (
                <div className="py-8 text-center rounded-xl border border-dashed border-slate-200 dark:border-slate-700 text-slate-400">
                  <Eye className="w-7 h-7 mx-auto mb-1.5 opacity-30" />
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">No one has seen this notification yet</p>
                  <p className="text-[10.5px] mt-0.5">Once users mark it read or open details, their exact timestamps appear here.</p>
                </div>
              ) : (
                <div className="relative pl-6 space-y-2.5 before:content-[''] before:absolute before:left-[11px] before:top-2 before:bottom-2 before:w-0.5 before:bg-indigo-200 dark:before:bg-indigo-800/60">
                  {views.map((v, idx) => {
                    const src = SOURCE_BADGES[v.source] || SOURCE_BADGES.MARK_READ;
                    return (
                      <div key={v.id || `${v.userId}-${idx}`} className="relative">
                        <span className="absolute -left-6 top-2.5 w-[22px] h-[22px] rounded-full bg-indigo-600 text-white text-[9px] font-extrabold flex items-center justify-center ring-4 ring-white dark:ring-slate-900">
                          {initialsOf(v.userName)}
                        </span>
                        <div className="p-2.5 rounded-xl bg-white dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                              <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{v.userName}</span>
                              {v.empId && (
                                <span className="text-[9.5px] font-mono font-semibold text-slate-400">{v.empId}</span>
                              )}
                              <span className="px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 border border-slate-200 dark:border-slate-700 uppercase">
                                {String(v.userRole || '').replace(/_/g, ' ')}
                              </span>
                            </div>
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-bold border uppercase shrink-0 ${src.cls}`}>
                              {src.label}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-slate-500 dark:text-slate-400 font-medium">
                            <span className="inline-flex items-center gap-1 font-mono">
                              <Clock className="w-3 h-3 text-emerald-500 shrink-0" />
                              First: <strong className="text-slate-700 dark:text-slate-200">{format(new Date(v.firstViewedAt), 'dd MMM yyyy, hh:mm:ss a')}</strong>
                            </span>
                            {v.viewCount > 1 && (
                              <span className="inline-flex items-center gap-1 font-mono">
                                Last: <strong className="text-slate-700 dark:text-slate-200">{format(new Date(v.lastViewedAt), 'dd MMM yyyy, hh:mm:ss a')}</strong>
                                <span className="px-1.5 py-0 rounded bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-300 font-bold text-[9.5px]">
                                  ×{v.viewCount}
                                </span>
                              </span>
                            )}
                            <span className="text-slate-400">({relativeTime(v.lastViewedAt)})</span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const NotificationsListPage = () => {
  const user = useAuthStore((state) => state.user);
  const isAdmin = user?.role === 'MAIN_MASTER';
  const navigate = useNavigate();

  const [notifications, setNotifications] = useState([]);
  const [facets, setFacets] = useState({ types: [], senderRoles: [], recipientRoles: [] });
  const [selectedIds, setSelectedIds] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetching, setFetching] = useState(false);
  const hasLoadedRef = useRef(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  // Filters & sorting
  const [dateRange, setDateRange] = useState({ preset: 'all', datePreset: 'all', startDate: '', endDate: '' });
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [senderFilter, setSenderFilter] = useState('ALL');
  const [recipientFilter, setRecipientFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [sortBy, setSortBy] = useState('eventAt');
  const [sortOrder, setSortOrder] = useState('desc');

  // Admin Eye timeline modal state
  const [viewModal, setViewModal] = useState({ open: false, loading: false, data: null, error: '' });

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(1);
    }, 220);
    return () => clearTimeout(t);
  }, [searchInput]);

  const { dateFrom, dateTo } = useMemo(() => computeDateBounds(dateRange), [dateRange]);

  const fetchFacets = useCallback(async () => {
    try {
      const { data } = await api.get('/notifications/facets');
      setFacets({
        types: data?.types || [],
        senderRoles: data?.senderRoles || [],
        recipientRoles: data?.recipientRoles || [],
      });
    } catch (_) {}
  }, []);

  const fetchNotifications = useCallback(async (silent = false) => {
    try {
      if (!silent && !hasLoadedRef.current) setLoading(true);
      setFetching(true);
      const params = {
        paginated: true,
        page,
        limit: pageSize,
        status: statusFilter,
        category: categoryFilter,
        type: typeFilter,
        senderRole: senderFilter,
        sortBy,
        sortOrder,
      };
      if (isAdmin && recipientFilter !== 'ALL') params.recipientRole = recipientFilter;
      if (dateFrom) params.dateFrom = dateFrom;
      if (dateTo) params.dateTo = dateTo;
      if (debouncedSearch) params.search = debouncedSearch;

      const { data } = await api.get('/notifications', { params });
      setNotifications(data.data || []);
      setTotalPages(data.meta?.totalPages || 1);
      setTotalItems(data.meta?.total || 0);
      hasLoadedRef.current = true;
    } catch (err) {
      console.error('Error fetching notifications', err);
    } finally {
      setLoading(false);
      setFetching(false);
    }
  }, [page, pageSize, statusFilter, categoryFilter, typeFilter, senderFilter, recipientFilter, isAdmin, dateFrom, dateTo, debouncedSearch, sortBy, sortOrder]);

  useEffect(() => {
    fetchFacets();
  }, [fetchFacets]);

  useEffect(() => {
    fetchNotifications(false);
  }, [fetchNotifications]);

  // Auto-refresh every 15s and immediately when switching back to this tab
  useAutoRefresh(() => {
    fetchNotifications(true);
    fetchFacets();
  }, 15000, true);

  const handleMarkAsRead = async (id, source = 'MARK_READ') => {
    if (String(id).startsWith('upcoming-delivery-')) return;
    try {
      await api.patch(`/notifications/${id}/seen`, { source });
      setNotifications((prev) => prev.map((n) => (
        n.id === id
          ? { ...n, seenAt: n.seenAt || new Date().toISOString(), viewCount: Math.max(1, (n.viewCount || 0) + (n.seenAt ? 0 : 1)) }
          : n
      )));
    } catch (err) {
      console.error('Failed to mark as seen', err);
    }
  };

  const handleMarkSelectedAsRead = async () => {
    const dbSelected = selectedIds.filter((id) => !String(id).startsWith('upcoming-delivery-'));
    if (dbSelected.length === 0) return;
    try {
      setFetching(true);
      await Promise.all(dbSelected.map((id) => api.patch(`/notifications/${id}/seen`, { source: 'MARK_READ' })));
      setNotifications((prev) => prev.map((n) => (
        dbSelected.includes(n.id) ? { ...n, seenAt: n.seenAt || new Date().toISOString() } : n
      )));
      setSelectedIds([]);
      fetchNotifications(true);
    } catch (err) {
      console.error('Failed to mark selected as read', err);
    } finally {
      setFetching(false);
    }
  };

  const handleMarkAllAsRead = async () => {
    try {
      setFetching(true);
      await api.patch('/notifications/seen-all');
      setSelectedIds([]);
      await fetchNotifications(true);
    } catch (err) {
      console.error('Failed to mark all as seen', err);
    } finally {
      setFetching(false);
    }
  };

  const handleOpenViewsTimeline = async (notif) => {
    setViewModal({ open: true, loading: true, data: null, error: '' });
    try {
      const { data } = await api.get(`/notifications/${notif.id}/views`);
      setViewModal({ open: true, loading: false, data, error: '' });
    } catch (err) {
      setViewModal({
        open: true,
        loading: false,
        data: null,
        error: err?.response?.data?.error || 'Failed to load viewer timeline.',
      });
    }
  };

  const handleNavigateToContext = (notif) => {
    if (!String(notif.id).startsWith('upcoming-delivery-')) {
      handleMarkAsRead(notif.id, 'VIEW_DETAILS');
    }
    const targetUrl = getNotificationTargetUrl(notif, user) || '/notifications';
    navigate(targetUrl, { state: { from: '/notifications' } });
  };

  const handleSortSelect = (val) => {
    const [col, ord] = String(val || 'eventAt:desc').split(':');
    setSortBy(col || 'eventAt');
    setSortOrder(ord === 'asc' ? 'asc' : 'desc');
    setPage(1);
  };

  const handleClearAll = () => {
    setDateRange({ preset: 'all', datePreset: 'all', startDate: '', endDate: '' });
    setStatusFilter('ALL');
    setCategoryFilter('ALL');
    setTypeFilter('ALL');
    setSenderFilter('ALL');
    setRecipientFilter('ALL');
    setSearchInput('');
    setDebouncedSearch('');
    setSortBy('eventAt');
    setSortOrder('desc');
    setPage(1);
    setSelectedIds([]);
  };

  const visibleNotifications = useMemo(() => (
    notifications.filter((n) => isVisibleToRole(n.type, user?.role))
  ), [notifications, user?.role]);

  const unreadSelectable = visibleNotifications.filter(
    (n) => !n.seenAt && !String(n.id).startsWith('upcoming-delivery-')
  );
  const isAllSelected = unreadSelectable.length > 0 && unreadSelectable.every((n) => selectedIds.includes(n.id));

  const toggleSelect = (id) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    const ids = unreadSelectable.map((n) => n.id);
    if (isAllSelected) {
      setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...ids])));
    }
  };

  const activeChips = [];
  if (dateRange.preset !== 'all' && (dateFrom || dateTo)) {
    const label = dateFrom && dateTo && dateFrom !== dateTo
      ? `Date: ${format(new Date(dateFrom), 'dd MMM')} – ${format(new Date(dateTo), 'dd MMM yyyy')}`
      : `Date: ${DATE_PRESET_LABELS[dateRange.preset] || dateFrom}`;
    activeChips.push({ key: 'date', label, onRemove: () => { setDateRange({ preset: 'all', datePreset: 'all', startDate: '', endDate: '' }); setPage(1); } });
  }
  if (statusFilter !== 'ALL') activeChips.push({ key: 'status', label: `Status: ${statusFilter}`, onRemove: () => { setStatusFilter('ALL'); setPage(1); } });
  if (categoryFilter !== 'ALL') {
    const cat = CATEGORIES.find((c) => c.value === categoryFilter);
    activeChips.push({ key: 'cat', label: `Category: ${cat?.label || categoryFilter}`, onRemove: () => { setCategoryFilter('ALL'); setPage(1); } });
  }
  if (typeFilter !== 'ALL') activeChips.push({ key: 'type', label: `Type: ${typeFilter.replace(/_/g, ' ')}`, onRemove: () => { setTypeFilter('ALL'); setPage(1); } });
  if (senderFilter !== 'ALL') activeChips.push({ key: 'sender', label: `Sender: ${senderFilter.replace(/_/g, ' ')}`, onRemove: () => { setSenderFilter('ALL'); setPage(1); } });
  if (isAdmin && recipientFilter !== 'ALL') activeChips.push({ key: 'recipient', label: `Target: ${recipientFilter.replace(/_/g, ' ')}`, onRemove: () => { setRecipientFilter('ALL'); setPage(1); } });
  if (debouncedSearch) activeChips.push({ key: 'search', label: `Search: "${debouncedSearch}"`, onRemove: () => { setSearchInput(''); setDebouncedSearch(''); setPage(1); } });

  const startIdx = totalItems > 0 ? (page - 1) * pageSize + 1 : 0;
  const endIdx = Math.min(page * pageSize, totalItems);

  return (
    <div className="w-full max-w-full overflow-x-clip px-1.5 sm:px-2.5 py-1.5 space-y-1.5 text-[11px]">
      {/* Compact Full-Width Search, Sort & Filters Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs p-2 space-y-1.5">
        <div className="flex flex-col md:flex-row items-stretch md:items-center gap-1.5">
          {/* Fuzzy Search */}
          <div className="relative flex-1 min-w-0">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search notifications by message, type, sender, reference ID, or metadata..."
              aria-label="Search notifications"
              className="w-full h-8 pl-8 pr-7 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 text-[11.5px] font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:bg-white dark:focus:bg-slate-900 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 transition-all"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => { setSearchInput(''); setDebouncedSearch(''); setPage(1); }}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 shrink-0">
            <div className="flex-1 sm:flex-none sm:w-44 min-w-[138px]">
              <SortSelect
                value={`${sortBy}:${sortOrder}`}
                onChange={handleSortSelect}
                options={SORT_OPTIONS}
                className="w-full [&>button]:w-full [&>button]:h-8 [&>button]:rounded-lg [&>button]:text-[11px]"
              />
            </div>

            <span
              title="Auto-refreshes every 15s and when returning to this tab"
              className="inline-flex items-center gap-1.5 h-8 px-2 rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold uppercase tracking-wide whitespace-nowrap shrink-0 select-none"
            >
              <span className={`w-1.5 h-1.5 rounded-full bg-emerald-500 ${fetching ? 'animate-ping' : 'animate-pulse'}`} />
              <span>{fetching ? 'Sync' : 'Auto'}</span>
            </span>

            {notifications.some((n) => !n.seenAt && !String(n.id).startsWith('upcoming-delivery-')) && (
              <button
                type="button"
                onClick={handleMarkAllAsRead}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 border border-indigo-200/70 dark:border-indigo-800/50 hover:bg-indigo-100 text-[10.5px] font-bold whitespace-nowrap cursor-pointer transition-colors"
              >
                <CheckCircle2 className="w-3 h-3 shrink-0" />
                <span>Mark all read</span>
              </button>
            )}

            {selectedIds.length > 0 && (
              <button
                type="button"
                onClick={handleMarkSelectedAsRead}
                className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10.5px] font-bold whitespace-nowrap cursor-pointer shadow-xs transition-colors"
              >
                <Check className="w-3 h-3 shrink-0" />
                <span>Read ({selectedIds.length})</span>
              </button>
            )}
          </div>
        </div>

        {/* 6-Column Compact Filters */}
        <div className={`grid grid-cols-2 sm:grid-cols-3 ${isAdmin ? 'xl:grid-cols-6' : 'xl:grid-cols-5'} gap-1.5`}>
          <div className="min-w-0">
            <label className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block mb-0.5 leading-none">
              Date Range
            </label>
            <DateRangeFilter
              value={dateRange}
              onChange={(next) => { setDateRange(next); setPage(1); }}
              className="w-full [&>button]:w-full [&>button]:h-7 [&>button]:px-2 [&>button]:justify-between [&>button]:rounded-lg [&>button]:text-[11px]"
            />
          </div>

          <div className="min-w-0">
            <label className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block mb-0.5 leading-none">
              Status
            </label>
            <SearchableSelect
              value={statusFilter}
              onChange={(e) => { setStatusFilter(e.target.value); setPage(1); }}
              searchPlaceholder="Status..."
              className="w-full h-7 px-2 rounded-lg border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
            >
              <option value="ALL">All Status</option>
              <option value="UNREAD">Unread Only</option>
              <option value="READ">Read Only</option>
            </SearchableSelect>
          </div>

          <div className="min-w-0">
            <label className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block mb-0.5 leading-none">
              Category
            </label>
            <SearchableSelect
              value={categoryFilter}
              onChange={(e) => { setCategoryFilter(e.target.value); setPage(1); }}
              searchPlaceholder="Search category..."
              className="w-full h-7 px-2 rounded-lg border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
            >
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>{c.label}</option>
              ))}
            </SearchableSelect>
          </div>

          <div className="min-w-0">
            <label className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block mb-0.5 leading-none">
              Exact Type
            </label>
            <SearchableSelect
              value={typeFilter}
              onChange={(e) => { setTypeFilter(e.target.value); setPage(1); }}
              searchPlaceholder="Search type..."
              className="w-full h-7 px-2 rounded-lg border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
            >
              <option value="ALL">All Types</option>
              {facets.types.map((t) => (
                <option key={t} value={t}>{t.replace(/_/g, ' ')}</option>
              ))}
            </SearchableSelect>
          </div>

          <div className="min-w-0">
            <label className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block mb-0.5 leading-none">
              Sender Role
            </label>
            <SearchableSelect
              value={senderFilter}
              onChange={(e) => { setSenderFilter(e.target.value); setPage(1); }}
              searchPlaceholder="Search sender..."
              className="w-full h-7 px-2 rounded-lg border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
            >
              <option value="ALL">All Senders</option>
              {facets.senderRoles.map((sr) => (
                <option key={sr} value={sr}>{sr.replace(/_/g, ' ')}</option>
              ))}
            </SearchableSelect>
          </div>

          {isAdmin && (
            <div className="min-w-0">
              <label className="text-[9px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 block mb-0.5 leading-none">
                Target Role
              </label>
              <SearchableSelect
                value={recipientFilter}
                onChange={(e) => { setRecipientFilter(e.target.value); setPage(1); }}
                searchPlaceholder="Search role..."
                className="w-full h-7 px-2 rounded-lg border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
              >
                <option value="ALL">All Roles</option>
                {facets.recipientRoles.map((rr) => (
                  <option key={rr} value={rr}>{rr.replace(/_/g, ' ')}</option>
                ))}
              </SearchableSelect>
            </div>
          )}
        </div>

        {/* Active Chips & Count */}
        {(activeChips.length > 0 || totalItems > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
            <div className="flex flex-wrap items-center gap-1 min-w-0">
              {activeChips.map((chip) => (
                <button
                  key={chip.key}
                  type="button"
                  onClick={chip.onRemove}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200/80 hover:bg-indigo-100 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30 cursor-pointer"
                >
                  <span className="truncate max-w-[160px]">{chip.label}</span>
                  <X className="w-2.5 h-2.5 shrink-0" />
                </button>
              ))}
              {activeChips.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearAll}
                  className="text-[10px] font-bold text-rose-600 hover:text-rose-700 dark:text-rose-400 px-1.5 py-0.5 rounded hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                >
                  Clear all
                </button>
              )}
            </div>
            <div className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap ml-auto">
              {totalItems > 0 ? `${startIdx}–${endIdx} of ${totalItems.toLocaleString()}` : '0 alerts'}
            </div>
          </div>
        )}
      </div>

      {/* Main Full-Width Notifications List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-xs overflow-hidden">
        {unreadSelectable.length > 0 && (
          <div className="px-2.5 py-1.5 bg-slate-50/70 dark:bg-slate-950/40 border-b border-slate-100 dark:border-slate-800 flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSelectAll}
              className="text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 cursor-pointer"
              title="Select all unread on this page"
            >
              {isAllSelected ? <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" /> : <Square className="w-4 h-4" />}
            </button>
            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
              Select all unread ({unreadSelectable.length})
            </span>
          </div>
        )}

        <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
          {loading && notifications.length === 0 ? (
            <div className="p-12 text-center flex flex-col items-center justify-center text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-600 mb-1.5" />
              <p className="text-xs font-semibold">Loading notifications…</p>
            </div>
          ) : visibleNotifications.length === 0 ? (
            <div className="p-12 text-center flex flex-col items-center justify-center text-slate-400">
              <Bell className="w-8 h-8 opacity-30 mb-2" />
              <p className="text-xs font-bold text-slate-600 dark:text-slate-300">No notifications match your filters</p>
              <p className="text-[10.5px] mt-0.5">Try clearing filters or selecting another date range.</p>
            </div>
          ) : (
            visibleNotifications.map((notif) => {
              const isSynthetic = String(notif.id).startsWith('upcoming-delivery-');
              const isReturned = notif.type === 'GRN_SUBMITTED' && ['Returned', 'RETURNED'].includes(notif.metadata?.confirmation_status);
              const isLabMuted = isReturned && user?.role === 'LAB_ASSISTANT';
              const isUnread = !notif.seenAt && !isLabMuted;
              const isSecurity = notif.type === 'SECURITY_ALERT';

              return (
                <div
                  key={notif.id}
                  className={`px-2.5 sm:px-3 py-2 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-2 ${
                    isSecurity
                      ? 'bg-rose-50/40 dark:bg-rose-950/15 border-l-[3px] border-l-rose-600'
                      : isUnread
                        ? 'bg-indigo-50/25 dark:bg-indigo-950/10 border-l-[3px] border-l-indigo-600'
                        : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/30 border-l-[3px] border-l-transparent'
                  } ${isLabMuted ? 'opacity-55' : ''}`}
                >
                  <div className="flex items-start gap-2 flex-1 min-w-0">
                    {isUnread && !isSynthetic ? (
                      <button
                        type="button"
                        onClick={() => toggleSelect(notif.id)}
                        className="mt-0.5 shrink-0 text-slate-400 hover:text-indigo-600 cursor-pointer"
                      >
                        {selectedIds.includes(notif.id) ? (
                          <CheckSquare className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                        ) : (
                          <Square className="w-4 h-4" />
                        )}
                      </button>
                    ) : (
                      <div className="hidden sm:block w-4 shrink-0" />
                    )}

                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center border shrink-0 ${
                      isSecurity
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800/60'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200/70 dark:border-slate-700'
                    }`}>
                      {getCategoryIcon(notif.type)}
                    </div>

                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`inline-flex items-center text-[9px] font-extrabold px-1.5 py-0.5 rounded-full border uppercase tracking-wide ${
                          PhaseColors[notif.type] || 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                        }`}>
                          {notif.type.replace(/_/g, ' ')}
                        </span>
                        <span className="text-[10px] font-semibold text-slate-400 font-mono" title={new Date(notif.eventAt).toLocaleString()}>
                          {format(new Date(notif.eventAt), 'dd MMM, HH:mm')} · {relativeTime(notif.eventAt)}
                        </span>
                        {notif.senderRole && (
                          <span className="text-[9.5px] font-bold text-slate-400 dark:text-slate-500 uppercase">
                            · From {String(notif.senderRole).replace(/_/g, ' ')}
                          </span>
                        )}
                      </div>

                      <p className="text-[11.5px] font-medium text-slate-800 dark:text-slate-100 leading-snug break-words">
                        {notif.message}
                      </p>

                      {notif.seenAt && notif.userSeenBy && (
                        <div className="flex items-center gap-1 text-[9.5px] text-slate-400 font-semibold">
                          <CheckCircle2 className="w-3 h-3 text-emerald-500 shrink-0" />
                          <span className="truncate">
                            Last seen by {notif.userSeenBy.name} ({String(notif.userSeenBy.role || '').replace(/_/g, ' ')}) · {format(new Date(notif.seenAt), 'dd MMM, hh:mm a')}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Right Actions */}
                  <div className="flex flex-wrap items-center justify-end gap-1.5 pl-6 sm:pl-9 md:pl-0 shrink-0">
                    {isAdmin && !isSynthetic && (
                      <button
                        type="button"
                        onClick={() => handleOpenViewsTimeline(notif)}
                        title="See which users viewed this notification & timeline"
                        className="inline-flex items-center gap-1 h-7 px-2 rounded-lg text-[10.5px] font-bold bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 dark:bg-slate-800 dark:hover:bg-indigo-950/50 dark:text-slate-200 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>{Number(notif.viewCount || 0)}</span>
                      </button>
                    )}

                    {isUnread && !isSynthetic && (
                      <button
                        type="button"
                        onClick={() => handleMarkAsRead(notif.id, 'MARK_READ')}
                        className="h-7 px-2 rounded-lg text-[10.5px] font-bold text-slate-600 dark:text-slate-300 hover:text-indigo-700 hover:bg-indigo-50 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 cursor-pointer whitespace-nowrap transition-colors"
                      >
                        Mark read
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => handleNavigateToContext(notif)}
                      className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg text-[10.5px] font-bold bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 border border-indigo-200/70 dark:border-indigo-800/50 cursor-pointer whitespace-nowrap transition-colors"
                    >
                      <span>Details</span>
                      <ArrowRight className="w-3 h-3 shrink-0" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Compact Pagination Footer */}
        <div className="px-2.5 py-1.5 border-t border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-950/30 flex flex-col md:flex-row items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">Rows:</span>
            <SearchableSelect
              value={String(pageSize)}
              onChange={(e) => { setPageSize(Number(e.target.value) || 15); setPage(1); }}
              searchPlaceholder="Size..."
              className="h-7 w-16 px-2 rounded-lg border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
            >
              {PAGE_SIZE_OPTIONS.map((sz) => (
                <option key={sz} value={String(sz)}>{sz}</option>
              ))}
            </SearchableSelect>
          </div>

          <div className="w-full md:w-auto flex justify-center md:justify-end overflow-x-auto max-w-full">
            <Pagination
              currentPage={page}
              totalPages={totalPages}
              totalRecords={totalItems}
              pageSize={pageSize}
              onPageChange={setPage}
            />
          </div>
        </div>
      </div>

      {/* Admin-only Seen Timeline Modal */}
      {isAdmin && (
        <NotificationViewsModal
          open={viewModal.open}
          loading={viewModal.loading}
          data={viewModal.data}
          error={viewModal.error}
          onClose={() => setViewModal({ open: false, loading: false, data: null, error: '' })}
        />
      )}
    </div>
  );
};

export default NotificationsListPage;
