import React, { useState, useEffect, useRef } from 'react';
import { Bell, CheckCircle2, Circle, ExternalLink, Activity, Package, AlertTriangle, XCircle, FlaskConical, Eye, Truck, Mail, FileText, ShieldAlert, Volume2, VolumeX } from 'lucide-react';
import useAuthStore from '@/app/store/authStore';
import { api } from '@/lib/axios';
import { useNavigate } from 'react-router-dom';
import {
  isVisibleToRole,
  NOTIFICATION_PHASE_COLORS as PhaseColors,
  getNotificationTargetUrl
} from '@/config/notifications.config';
import sseManager from '@/utils/sseManager';
import { NotificationViewsModal } from '@/components/notifications/NotificationViewsModal';

const relativeTime = (dateStr) => {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);

  if (diffMins < 1) return 'Just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${diffDays}d ago`;
};

const SECURITY_MUTE_KEY = 'erp_security_alert_muted';

const playSecurityChime = () => {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const freqs = [880, 660];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + idx * 0.16);
      gain.gain.setValueAtTime(0.001, now + idx * 0.16);
      gain.gain.exponentialRampToValueAtTime(0.18, now + idx * 0.16 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.16 + 0.15);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.16);
      osc.stop(now + idx * 0.16 + 0.16);
    });
    setTimeout(() => ctx.close().catch(() => {}), 600);
  } catch (_) {}
};

const NotificationBell = () => {
  const user = useAuthStore(state => state.user);
  const isAdmin = String(user?.role || '').trim().toUpperCase() === 'MAIN_MASTER';
  const [notifications, setNotifications] = useState([]);
  const [isOpen, setIsOpen] = useState(false);
  const [viewModal, setViewModal] = useState({ open: false, loading: false, data: null, error: '' });
  const [isSecurityMuted, setIsSecurityMuted] = useState(() => {
    try { return localStorage.getItem(SECURITY_MUTE_KEY) === 'true'; } catch { return false; }
  });
  const isSecurityMutedRef = useRef(isSecurityMuted);
  useEffect(() => { isSecurityMutedRef.current = isSecurityMuted; }, [isSecurityMuted]);
  const userRoleRef = useRef(user?.role);
  useEffect(() => { userRoleRef.current = user?.role; }, [user?.role]);
  const toggleSecurityMute = (e) => {
    e.stopPropagation();
    setIsSecurityMuted((prev) => {
      const next = !prev;
      try { localStorage.setItem(SECURITY_MUTE_KEY, String(next)); } catch (_) {}
      return next;
    });
  };
  const dropdownRef = useRef(null);
  const navigate = useNavigate();

  const isInitialLoadRef = useRef(true);
  const knownNotificationIdsRef = useRef(new Set());

  useEffect(() => {
    let isSubscribed = true;

    // Fast sync function to guarantee live updates even if SSE is temporarily reconnecting
    const syncNotifications = async () => {
      try {
        const token = useAuthStore.getState().token;
        if (!token) return;
        const res = await api.get('/notifications');
        const freshList = res.data || [];

        if (!isSubscribed) return;

        if (isInitialLoadRef.current) {
          isInitialLoadRef.current = false;
          freshList.forEach(n => knownNotificationIdsRef.current.add(n.id));
          setNotifications(freshList);
          return;
        }

        // Detect brand new notifications that were not previously in state
        const brandNew = freshList.filter(n => !knownNotificationIdsRef.current.has(n.id));

        if (brandNew.length > 0) {
          brandNew.forEach(n => {
            knownNotificationIdsRef.current.add(n.id);
            if (n.type === 'SECURITY_ALERT' && userRoleRef.current === 'MAIN_MASTER' && !isSecurityMutedRef.current) {
              playSecurityChime();
            }
            // Dispatch live notification event for real-time stacked toast
            window.dispatchEvent(new CustomEvent('notification-received', { detail: n }));
          });

          setNotifications(freshList);
        }
      } catch (err) {
        // Silently handle transient network errors
      }
    };

    // Initial fetch on mount
    syncNotifications();

    // Subscribe to unified multi-tab SSE manager (BroadcastChannel leader election)
    const handleIncoming = (newNotif) => {
      if (!isSubscribed || !newNotif || !newNotif.id) return;
      const isFresh = !knownNotificationIdsRef.current.has(newNotif.id);
      knownNotificationIdsRef.current.add(newNotif.id);
      if (isFresh && !isInitialLoadRef.current && newNotif.type === 'SECURITY_ALERT' && userRoleRef.current === 'MAIN_MASTER' && !isSecurityMutedRef.current) {
        playSecurityChime();
      }

      setNotifications(prev => {
        if (prev.some(n => n.id === newNotif.id)) return prev;
        return [newNotif, ...prev];
      });
    };

    const unsubscribeSSE = sseManager.subscribe(handleIncoming);

    return () => {
      isSubscribed = false;
      unsubscribeSSE();
    };
  }, []);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (e.target?.closest?.('[data-views-modal="true"]')) return;
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape' && !viewModal.open) setIsOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [viewModal.open]);

  const getNotificationUrl = (notif) => {
    const { type, metadata = {} } = notif;
    if (type === 'EMAIL_SENT' || type === 'EMAIL_FAILED') {
      if (metadata?.documentType === 'PR') return '/asset-management/requests';
      if (metadata?.documentType === 'PO') return metadata?.documentNo ? `/purchase-orders/${metadata.documentNo}` : '/purchase-orders';
      if (metadata?.documentType === 'RFQ' || metadata?.documentType === 'PQ' || metadata?.documentType === 'QUOTATION') {
        return '/asset-management/quotations';
      }
      return '/asset-management/requests';
    }
    return getNotificationTargetUrl(notif, user);
  };

  const handleOpen = async (notif) => {
    const isSynthetic = String(notif.id).startsWith('upcoming-delivery-');
    if (!isSynthetic) {
      if (!notif.seenAt) {
        try {
          await api.patch(`/notifications/${notif.id}/seen`, { source: 'VIEW_DETAILS' });
          setNotifications(prev => prev.map(n => 
            n.id === notif.id ? { ...n, seenAt: new Date().toISOString() } : n
          ));
        } catch (err) {
          console.error("Failed to mark as seen", err);
        }
      } else {
        // Record this user's view in notification_views without altering first-seen timestamp
        api.patch(`/notifications/${notif.id}/seen`, { source: 'VIEW_DETAILS' }).catch(() => {});
      }
    }

    const targetUrl = getNotificationUrl(notif);
    if (targetUrl) {
      navigate(targetUrl, { state: { from: '/notifications' } });
      setIsOpen(false);
    }
  };

  const handleOpenViewsTimeline = async (e, notif) => {
    e.stopPropagation();
    if (!isAdmin || String(notif.id).startsWith('upcoming-delivery-')) return;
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

  const handleMarkAllRead = async () => {
    try {
      await api.patch('/notifications/seen-all');
      setNotifications(prev => prev.map(n => ({
        ...n,
        seenAt: n.seenAt || new Date().toISOString()
      })));
    } catch (err) {
      console.error("Failed to mark all as seen", err);
    }
  };

  const handleActionClick = (e, url) => {
    e.stopPropagation();
    navigate(url);
    setIsOpen(false);
  };

  const visibleNotifications = notifications.filter((n) => {
    if (!isVisibleToRole(n.type, user?.role)) return false;
    const isAdmin = user?.role === 'MAIN_MASTER';
    const isMgr = ['MAIN_MASTER', 'SUPERVISOR'].includes(user?.role);
    const meta = n.metadata || {};

    if (!isMgr && meta?.targetUserId && meta.targetUserId !== user?.id) {
      return false;
    }

    if (n.type === 'HRM_FEED_POSTED' || n.type === 'HRM_HOLIDAY_ADDED') {
      if (isAdmin) return true;
      if (meta?.isGlobal) return true;
      if (meta?.authorId && meta.authorId === user?.id) return true;
      if (meta?.adminOnly) return isAdmin;
      const tRoles = Array.isArray(meta?.targetRoles) ? meta.targetRoles : [];
      const tUsers = Array.isArray(meta?.targetUserIds) ? meta.targetUserIds : [];
      if (tUsers.includes(user?.id)) return true;
      if (tRoles.includes(user?.role)) return true;
      return tRoles.length === 0 && tUsers.length === 0;
    }

    return true;
  });
  const unreadCount = visibleNotifications.filter(n => !n.seenAt).length;
  const hasUnreadSecurityAlert = visibleNotifications.some(n => !n.seenAt && n.type === 'SECURITY_ALERT');

  const renderNotificationContent = (notif) => {
    const { type, metadata = {}, message, eventAt, referenceType } = notif;
    const role = user?.role;

    // Security Alert (MAIN_MASTER only)
    if (type === 'SECURITY_ALERT') {
      const targetUrl = '/admin/system-logs?folder=security';
      return (
        <div
          className="p-2.5 sm:p-3 rounded-lg border cursor-pointer transition-colors min-w-0 bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800/60"
          onClick={(e) => handleActionClick(e, targetUrl)}
        >
          <div className="flex items-center gap-1.5 mb-1">
            <ShieldAlert className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider truncate text-rose-700 dark:text-rose-300">
              Security Alert{metadata?.eventType ? ` · ${metadata.eventType.replace(/_/g, ' ')}` : ''}
            </span>
          </div>
          <p className="text-[11px] sm:text-xs font-semibold text-rose-950 dark:text-rose-100 mb-2 leading-snug break-words">{message}</p>
          <button
            type="button"
            onClick={(e) => handleActionClick(e, targetUrl)}
            className="text-[10.5px] sm:text-[11px] bg-rose-600 hover:bg-rose-700 text-white font-bold px-2.5 py-1 rounded-lg flex items-center gap-1 shadow-sm transition-all cursor-pointer"
          >
            <span>View Security Logs</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      );
    }

    // HRM Feed Posted / Common Holiday Added
    if (type === 'HRM_FEED_POSTED' || type === 'HRM_HOLIDAY_ADDED') {
      const fid = metadata?.announcementId || notif.referenceId;
      const redirectUrl = fid && fid !== 'NONE' ? `/hrm/my-space?tab=feeds&feedId=${fid}` : '/hrm/my-space?tab=feeds';
      const isHoliday = type === 'HRM_HOLIDAY_ADDED';
      return (
        <div
          className={`p-2.5 sm:p-3 rounded-lg border cursor-pointer transition-colors min-w-0 ${
            isHoliday
              ? 'bg-sky-50/80 dark:bg-sky-950/20 border-sky-200 dark:border-sky-800/40'
              : 'bg-indigo-50/80 dark:bg-indigo-950/20 border-indigo-200 dark:border-indigo-800/40'
          }`}
          onClick={(e) => handleActionClick(e, redirectUrl)}
        >
          <div className="flex items-center gap-1.5 mb-1">
            <Mail className={`w-3.5 h-3.5 shrink-0 ${isHoliday ? 'text-sky-600 dark:text-sky-400' : 'text-indigo-600 dark:text-indigo-400'}`} />
            <span className={`text-[10px] sm:text-[11px] font-bold uppercase tracking-wider truncate ${isHoliday ? 'text-sky-700 dark:text-sky-300' : 'text-indigo-700 dark:text-indigo-300'}`}>
              {isHoliday ? 'Common Holiday Added' : 'New Feed Update'}
            </span>
          </div>
          <p className="text-[11px] sm:text-xs font-semibold text-slate-800 dark:text-slate-100 mb-2 leading-snug break-words">{message}</p>
          <button
            type="button"
            onClick={(e) => handleActionClick(e, redirectUrl)}
            className={`text-[10.5px] sm:text-[11px] text-white font-bold px-2.5 py-1 rounded-lg flex items-center gap-1 shadow-sm transition-all cursor-pointer ${isHoliday ? 'bg-sky-600 hover:bg-sky-700' : 'bg-indigo-600 hover:bg-indigo-700'}`}
          >
            <span>{isHoliday ? 'View Holiday' : 'Open Feed'}</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      );
    }

    // Leave Request Submitted / Approved / Rejected / Updated
    if (type.startsWith('LEAVE_REQUEST_')) {
      const isMgr = ['MAIN_MASTER', 'SUPERVISOR'].includes(role);
      const targetUrl = isMgr ? '/hrm/leave-tracker' : '/hrm/my-space?tab=leave';
      const tone =
        type === 'LEAVE_REQUEST_APPROVED'
          ? { wrap: 'bg-emerald-50/80 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-800/40', text: 'text-emerald-700 dark:text-emerald-300', btn: 'bg-emerald-600 hover:bg-emerald-700', title: 'Leave Approved', action: 'View Leave' }
          : type === 'LEAVE_REQUEST_REJECTED'
            ? { wrap: 'bg-rose-50/80 dark:bg-rose-950/20 border-rose-200 dark:border-rose-800/40', text: 'text-rose-700 dark:text-rose-300', btn: 'bg-rose-600 hover:bg-rose-700', title: 'Leave Rejected (Not Taken)', action: 'View Details' }
            : type === 'LEAVE_REQUEST_UPDATED'
              ? { wrap: 'bg-blue-50/80 dark:bg-blue-950/20 border-blue-200 dark:border-blue-800/40', text: 'text-blue-700 dark:text-blue-300', btn: 'bg-blue-600 hover:bg-blue-700', title: 'Leave Request Updated', action: 'Open Leave Tracker' }
              : { wrap: 'bg-amber-50/80 dark:bg-amber-950/20 border-amber-200 dark:border-amber-800/40', text: 'text-amber-700 dark:text-amber-300', btn: 'bg-amber-600 hover:bg-amber-700', title: 'Leave Approval Required', action: isMgr ? 'Accept / Reject' : 'View Leave' };

      return (
        <div
          className={`p-3 rounded-lg border cursor-pointer transition-colors ${tone.wrap}`}
          onClick={(e) => handleActionClick(e, targetUrl)}
        >
          <div className="flex items-center gap-1.5 mb-1.5">
            {type === 'LEAVE_REQUEST_APPROVED' ? (
              <CheckCircle2 className={`w-4 h-4 ${tone.text}`} />
            ) : type === 'LEAVE_REQUEST_REJECTED' ? (
              <XCircle className={`w-4 h-4 ${tone.text}`} />
            ) : (
              <AlertTriangle className={`w-4 h-4 ${tone.text}`} />
            )}
            <span className={`text-[11px] font-bold uppercase tracking-wider ${tone.text}`}>{tone.title}</span>
          </div>
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 mb-2 leading-relaxed">{message}</p>
          <button
            type="button"
            onClick={(e) => handleActionClick(e, targetUrl)}
            className={`text-[11px] text-white font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 shadow-sm transition-all cursor-pointer ${tone.btn}`}
          >
            <span>{tone.action}</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      );
    }

    // Live Quotation Received
    if (type === 'QUOTATION_RECEIVED') {
      const isAsset = metadata?.is_asset || referenceType === 'ASSET_PQ';
      const redirectUrl = isAsset ? '/asset-management/quotations' : '/purchase-quotations';
      return (
        <div 
          className="bg-emerald-50/80 dark:bg-emerald-950/20 p-3 rounded-lg border border-emerald-200 dark:border-emerald-800/40 cursor-pointer hover:bg-emerald-100/50 transition-colors"
          onClick={(e) => handleActionClick(e, redirectUrl)}
        >
          <div className="flex items-center gap-1.5 mb-1.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 uppercase tracking-wider">New Quotation Received</span>
          </div>
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 mb-2 leading-relaxed">{message}</p>
          <button
            onClick={(e) => handleActionClick(e, redirectUrl)}
            className="text-[11px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 shadow-sm transition-all"
          >
            <span>📄 Review Quotation</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>
      );
    }

    // Live Quotation Resubmission Requested
    if (type === 'QUOTATION_RESUBMISSION_REQUESTED') {
      const isAsset = metadata?.is_asset || referenceType === 'ASSET_PQ';
      const redirectUrl = isAsset ? '/asset-management/quotations' : '/purchase-quotations';
      return (
        <div 
          className="bg-amber-50/80 dark:bg-amber-950/20 p-3 rounded-lg border border-amber-200 dark:border-amber-800/40 cursor-pointer hover:bg-amber-100/50 transition-colors"
          onClick={(e) => handleActionClick(e, redirectUrl)}
        >
          <div className="flex items-center gap-1.5 mb-1.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span className="text-[11px] font-bold text-amber-700 dark:text-amber-300 uppercase tracking-wider">Price Resubmission Request</span>
          </div>
          <p className="text-xs font-semibold text-slate-800 dark:text-slate-100 mb-2 leading-relaxed">{message}</p>
          <button
            onClick={(e) => handleActionClick(e, redirectUrl)}
            className="text-[11px] bg-amber-600 hover:bg-amber-700 text-white font-bold px-3 py-1.5 rounded-lg flex items-center gap-1 shadow-sm transition-all"
          >
            <span>⚠️ Review Request</span>
          </button>
        </div>
      );
    }

    // Live Email Sent Confirmation
    if (type === 'EMAIL_SENT') {
      let redirectUrl = '/asset-management/requests';
      if (metadata?.documentType === 'PO') redirectUrl = metadata?.documentNo ? `/purchase-orders/${metadata.documentNo}` : '/purchase-orders';
      if (metadata?.documentType === 'RFQ' || metadata?.documentType === 'PQ' || metadata?.documentType === 'QUOTATION') redirectUrl = '/asset-management/quotations';
      return (
        <div 
          className="bg-sky-50/80 dark:bg-sky-950/20 p-2.5 sm:p-3 rounded-lg border border-sky-200 dark:border-sky-800/40 cursor-pointer hover:bg-sky-100/50 transition-colors min-w-0"
          onClick={(e) => handleActionClick(e, redirectUrl)}
        >
          <div className="flex items-center gap-1.5 mb-1">
            <Mail className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <span className="text-[10.5px] sm:text-[11px] font-bold text-sky-700 dark:text-sky-300 uppercase tracking-wider truncate">Email Dispatched</span>
          </div>
          <p className="text-[11.5px] sm:text-xs font-medium text-slate-800 dark:text-slate-200 mb-2 leading-relaxed break-words">{message}</p>
          <button
            onClick={(e) => handleActionClick(e, redirectUrl)}
            className="text-[10.5px] sm:text-[11px] bg-sky-600 hover:bg-sky-700 text-white font-bold px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg flex items-center gap-1 shadow-sm transition-all"
          >
            <span>View Details</span>
          </button>
        </div>
      );
    }

    // Live Email Delivery Failure Alert
    if (type === 'EMAIL_FAILED') {
      return (
        <div 
          className="bg-rose-50/80 dark:bg-rose-950/20 p-3 rounded-lg border border-rose-200 dark:border-rose-800/40 cursor-pointer hover:bg-rose-100/50 transition-colors"
          onClick={(e) => handleActionClick(e, '/notifications')}
        >
          <div className="flex items-center gap-1.5 mb-1.5">
            <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
            <span className="text-[11px] font-bold text-rose-700 dark:text-rose-300 uppercase tracking-wider">Email Dispatch Failed</span>
          </div>
          <p className="text-xs font-semibold text-rose-900 dark:text-rose-200 mb-2 leading-relaxed">{message}</p>
        </div>
      );
    }

    if (type === 'UPCOMING_DELIVERY') {
      return (
        <div 
          className="bg-indigo-50 dark:bg-indigo-950/20 p-3 rounded-md border border-indigo-200 dark:border-indigo-900 cursor-pointer hover:bg-indigo-100/50 dark:hover:bg-indigo-950/40" 
          onClick={(e) => handleActionClick(e, '/grn/upcoming')}
        >
          <div className="flex items-center gap-2 mb-1.5">
            <Truck className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-indigo-600 dark:text-indigo-400" />
            <span className="text-xs font-bold text-indigo-700 dark:text-indigo-400 uppercase tracking-wider">Upcoming RM Delivery</span>
          </div>
          <p className="text-[11px] sm:text-xs font-medium text-slate-800 dark:text-slate-200 mb-2">{message}</p>
          <button 
            onClick={(e) => handleActionClick(e, '/grn/upcoming')}
            className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded hover:bg-indigo-700 font-bold flex items-center shadow-sm"
          >
            Go to Deliveries
          </button>
        </div>
      );
    }

    // Phase 1: PO CREATED
    if (type === 'PO_CREATED' || type === 'PO_UPDATED' || type === 'PO_STATUS_CHANGED') {
      if (role === 'MAIN_MASTER' || role === 'SUPERVISOR' || role === 'PURCHASE_ACCOUNTANT') {
        return (
          <div className="bg-indigo-50 p-3 rounded-md border border-indigo-200 cursor-pointer hover:bg-indigo-100" onClick={(e) => handleActionClick(e, `/purchase-orders/${metadata.po_id}`)}>
            <p className="text-[11px] sm:text-xs font-medium text-indigo-900 mb-2">{message}</p>
            <div className="flex space-x-2">
              <button 
                onClick={(e) => handleActionClick(e, `/purchase-orders/${metadata.po_id}`)}
                className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-md hover:bg-indigo-700 flex items-center shadow-sm"
              >
                View PO Details
              </button>
            </div>
          </div>
        );
      }
      if (role === 'MATERIALS_RECEIVER') {
        return (
          <div className="bg-indigo-50 p-3 rounded-md border border-indigo-200 cursor-pointer hover:bg-indigo-100" onClick={(e) => handleActionClick(e, `/purchase-orders/${metadata.po_id}`)}>
            <p className="text-[11px] sm:text-xs font-medium text-indigo-900 mb-2">{message}</p>
            <button 
              onClick={(e) => handleActionClick(e, `/purchase-orders/${metadata.po_id}`)}
              className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-md hover:bg-indigo-700 flex items-center shadow-sm"
            >
              View PO
            </button>
          </div>
        );
      }
    }

    // Phase 2: GRN Submitted
    if (type === 'GRN_SUBMITTED') {
      const isReturned = metadata.confirmation_status === 'Returned' || metadata.confirmation_status === 'RETURNED';
      
      if (role === 'PURCHASE_ACCOUNTANT') {
        return (
          <div className={isReturned ? "bg-red-50 p-2 rounded-md border border-red-200" : ""}>
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{message}</p>
          </div>
        );
      }
      
      if (role === 'LAB_ASSISTANT') {
        if (isReturned) {
          return (
            <div className="bg-slate-100 p-3 rounded-md text-slate-500 italic border border-slate-200">
              <p className="text-sm">RM #{metadata.rm_id} returned to supplier — no testing required</p>
            </div>
          );
        } else if (metadata.is_tested) {
          const decisionColor = 
            metadata.grn_status === 'APPROVED' ? 'text-emerald-700 bg-emerald-50 border-emerald-200' :
            metadata.grn_status === 'REJECTED' ? 'text-rose-700 bg-rose-50 border-rose-200' :
            'text-amber-700 bg-amber-50 border-amber-200';
          const decisionLabel = 
            metadata.grn_status === 'APPROVED' ? 'Passed / Approved' :
            metadata.grn_status === 'REJECTED' ? 'Failed / Rejected' : 'Re-sample Requested';

          return (
            <div className={`p-3 rounded-md border ${decisionColor}`}>
              <p className="text-[11px] sm:text-xs font-medium mb-1">RM #{metadata.rm_id} — Lab Test Completed</p>
              <div className="flex items-center justify-between mt-1">
                <span className="text-xs font-bold uppercase">{decisionLabel}</span>
                <button
                  onClick={(e) => { e.stopPropagation(); handleOpen(notif); }}
                  className="text-[10px] bg-slate-800 text-white px-2 py-1 rounded hover:bg-slate-900 transition flex items-center shadow-sm"
                >
                  <Eye className="w-2.5 h-2.5 mr-0.5" /> View Report
                </button>
              </div>
            </div>
          );
        } else {
          return (
            <div className="bg-blue-50 p-3 rounded-md border border-blue-200">
              <p className="text-[11px] sm:text-xs font-medium text-blue-900 mb-2">RM #{metadata.rm_id} has arrived — ready for testing</p>
              <button 
                onClick={(e) => { e.stopPropagation(); handleOpen(notif); }}
                className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-md hover:bg-indigo-700 flex items-center shadow-sm"
              >
                <FlaskConical className="w-3 h-3 mr-1" /> Start Test
              </button>
            </div>
          );
        }
      }
    }

    // Phase 3: LAB RM APPROVED
    if (type === 'LAB_RM_APPROVED') {
      if (role === 'MATERIALS_RECEIVER') {
        return (
          <div>
            <p className="text-sm text-slate-700 dark:text-slate-300 mb-2 leading-relaxed">{message}</p>
            <button 
              onClick={(e) => handleActionClick(e, `/grn/${metadata.grn_id}/final-qty`)}
              className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-md hover:bg-indigo-700 flex items-center"
            >
              Enter Final Approved Quantity
            </button>
          </div>
        );
      }
      if (role === 'PRODUCTION_STAFF') {
        return (
          <div className="bg-emerald-50 p-3 rounded-md border border-emerald-200">
            <p className="text-[11px] sm:text-xs font-medium text-emerald-900 mb-2">RM #{metadata.rm_id} · {metadata.rm_name} approved — ready to plan production</p>
            <button 
              onClick={(e) => handleActionClick(e, `/production/rm/${metadata.rm_id}`)}
              className="text-xs bg-emerald-600 text-white px-3 py-1.5 rounded-md hover:bg-emerald-700 flex items-center shadow-sm"
            >
              Plan Production
            </button>
          </div>
        );
      }
    }

    // Phase 3: LAB RM REJECTED
    if (type === 'LAB_RM_REJECTED' && role === 'MATERIALS_RECEIVER') {
      return (
        <div>
          <p className="text-sm text-slate-700 dark:text-slate-300 mb-2 leading-relaxed">{message}</p>
          <button 
            onClick={(e) => handleActionClick(e, `/grn/${metadata.grn_id || metadata.rm_id}/return`)}
            className="text-xs bg-rose-600 text-white px-3 py-1.5 rounded-md hover:bg-rose-700 flex items-center"
          >
            Manage Return / Hold
          </button>
        </div>
      );
    }

    // Phase 3: LAB RM RESAMPLE
    if (type === 'LAB_RM_RESAMPLE' && role === 'MATERIALS_RECEIVER') {
      return (
        <div className="bg-amber-50 p-3 rounded-md border border-amber-200">
          <p className="text-[11px] sm:text-xs font-medium text-amber-900 mb-2">Lab requires a new sample for RM #{metadata.rm_id}</p>
          <button 
            onClick={(e) => handleActionClick(e, `/grn/${metadata.grn_id}/sample`)}
            className="text-xs bg-amber-600 text-white px-3 py-1.5 rounded-md hover:bg-amber-700 flex items-center shadow-sm"
          >
            Send Sample
          </button>
        </div>
      );
    }

    // Phase 3b: FINAL QTY SUBMITTED
    if (type === 'FINAL_QTY_SUBMITTED' && role === 'PRODUCTION_STAFF') {
      return (
        <div className="bg-blue-50 p-3 rounded-md border border-blue-200">
          <p className="text-[11px] sm:text-xs font-medium text-blue-900">
            RM #{metadata.rm_id} · {metadata.rm_name} — {metadata.final_approved_qty} {metadata.uom} queued for production
          </p>
        </div>
      );
    }

    // Phase 4: PRODUCTION STARTED
    if (type === 'PRODUCTION_STARTED' && role === 'LAB_ASSISTANT') {
      return (
        <div className="bg-slate-50 p-3 rounded-md border border-slate-200">
          <p className="text-[11px] sm:text-xs font-medium text-slate-700">Batch #{metadata.batch_id} in progress — prepare for QC</p>
        </div>
      );
    }

    // Phase 4: PRODUCTION COMPLETED
    if (type === 'PRODUCTION_COMPLETED' && role === 'LAB_ASSISTANT') {
      const eventTime = new Date(eventAt).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      return (
        <div className="bg-indigo-50 p-3 rounded-md border border-indigo-200">
          <p className="text-[11px] sm:text-xs font-medium text-indigo-900 mb-2">Batch #{metadata.batch_id} completed at {eventTime} — QC test required</p>
          <button 
            onClick={(e) => handleActionClick(e, `/lab/production/${metadata.batch_id}`)}
            className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-md hover:bg-indigo-700 flex items-center shadow-sm"
          >
            Start QC Test
          </button>
        </div>
      );
    }

    // Phase 5: PRODUCTION QC PASSED
    if (type === 'PRODUCTION_QC_PASSED') {
      if (role === 'PRODUCTION_STAFF') {
        return (
          <div className="bg-emerald-50 p-3 rounded-md border border-emerald-200">
            <p className="text-[11px] sm:text-xs font-medium text-emerald-900">Batch #{metadata.batch_id} passed QC — stock handed to sales</p>
          </div>
        );
      }
      if (role === 'SALES_TEAM') {
        const availableSince = new Date(eventAt).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
        return (
          <div className="bg-gradient-to-r from-emerald-500 to-teal-600 p-4 rounded-lg shadow-md text-white mt-2 relative overflow-hidden">
            <div className="absolute -right-4 -top-4 opacity-10">
              <Package className="w-24 h-24" />
            </div>
            <h4 className="font-bold text-lg mb-2 flex items-center">
              <CheckCircle2 className="w-5 h-5 mr-2" /> New Stock Available
            </h4>
            <div className="space-y-1 text-sm font-medium opacity-90 mb-3">
              <p>Batch #{metadata.batch_id} · {metadata.product_name}</p>
              <p>Qty: {metadata.approved_qty} pcs</p>
              <p>Expiry: {metadata.expiry_date}</p>
              <p>QC Ref: {metadata.qc_test_id}</p>
              <p className="text-xs mt-2 opacity-75">Available since: {availableSince}</p>
            </div>
            <button 
              onClick={(e) => handleActionClick(e, `/stock/ready/${metadata.batch_id}`)}
              className="text-sm bg-white text-emerald-700 px-4 py-2 rounded-md hover:bg-slate-50 flex items-center font-bold shadow-sm transition-colors"
            >
              View Stock <ExternalLink className="w-4 h-4 ml-2" />
            </button>
          </div>
        );
      }
    }

    // Phase 5: PRODUCTION QC FAILED
    if (type === 'PRODUCTION_QC_FAILED' && role === 'PRODUCTION_STAFF') {
      const eventTime = new Date(eventAt).toLocaleString('en-GB', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      return (
        <div className="bg-rose-50 p-3 rounded-md border border-rose-200 mt-2">
          <h4 className="text-rose-800 font-bold flex items-center text-sm mb-1">
            <AlertTriangle className="w-4 h-4 mr-1.5" /> Action Required
          </h4>
          <p className="text-[11px] sm:text-xs font-medium text-rose-900 mb-2">Batch #{metadata.batch_id} failed QC at {eventTime} — review required. Reason: {metadata.notes}</p>
          <div className="flex space-x-2 mt-3">
            <button 
              onClick={(e) => handleActionClick(e, `/production/discard/${metadata.batch_id}`)}
              className="text-xs bg-rose-600 text-white px-3 py-1.5 rounded-md hover:bg-rose-700 flex items-center shadow-sm"
            >
              <XCircle className="w-3.5 h-3.5 mr-1" /> Discard
            </button>
            <button 
              onClick={(e) => handleActionClick(e, `/production/reprocess/${metadata.batch_id}`)}
              className="text-xs bg-white text-rose-700 border border-rose-200 px-3 py-1.5 rounded-md hover:bg-rose-50 flex items-center shadow-sm"
            >
              <Activity className="w-3.5 h-3.5 mr-1" /> Re-process
            </button>
          </div>
        </div>
      );
    }

    // Asset Management notifications
    if (type.startsWith('ASSET_PR')) {
      const isApproved = type === 'ASSET_PR_APPROVED';
      return (
        <div className={`p-3 rounded-md border cursor-pointer hover:opacity-90 ${isApproved ? 'bg-emerald-50 border-emerald-200' : 'bg-violet-50 border-violet-200'}`}
          onClick={(e) => handleActionClick(e, '/asset-management/requests')}>
          <p className={`text-sm font-medium mb-2 ${isApproved ? 'text-emerald-900' : 'text-violet-900'}`}>{message}</p>
          <button
            onClick={(e) => handleActionClick(e, '/asset-management/requests')}
            className={`text-xs text-white px-3 py-1.5 rounded-md flex items-center shadow-sm ${isApproved ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-violet-600 hover:bg-violet-700'}`}
          >
            {isApproved ? '📋 View & Proceed to Quotation' : '📋 View Purchase Request'}
          </button>
        </div>
      );
    }

    if (type === 'ASSET_PQ_CREATED') {
      return (
        <div className="bg-sky-50 p-3 rounded-md border border-sky-200 cursor-pointer hover:bg-sky-100"
          onClick={(e) => handleActionClick(e, '/asset-management/quotations')}>
          <p className="text-[11px] sm:text-xs font-medium text-sky-900 mb-2">{message}</p>
          <button
            onClick={(e) => handleActionClick(e, '/asset-management/quotations')}
            className="text-xs bg-sky-600 text-white px-3 py-1.5 rounded-md hover:bg-sky-700 flex items-center shadow-sm"
          >
            📄 Compare Quotations
          </button>
        </div>
      );
    }

    if (type === 'ASSET_PO_CREATED') {
      return (
        <div className="bg-indigo-50 p-3 rounded-md border border-indigo-200 cursor-pointer hover:bg-indigo-100"
          onClick={(e) => handleActionClick(e, '/asset-management/orders')}>
          <p className="text-[11px] sm:text-xs font-medium text-indigo-900 mb-2">{message}</p>
          <div className="flex gap-2">
            <button
              onClick={(e) => handleActionClick(e, '/asset-management/orders')}
              className="text-xs bg-indigo-600 text-white px-3 py-1.5 rounded-md hover:bg-indigo-700 flex items-center shadow-sm"
            >
              🛒 View Purchase Order
            </button>
            <button
              onClick={(e) => handleActionClick(e, '/asset-management/grpo')}
              className="text-xs bg-white text-indigo-700 border border-indigo-200 px-3 py-1.5 rounded-md hover:bg-indigo-50 flex items-center shadow-sm"
            >
              📦 Prepare GRPO
            </button>
          </div>
        </div>
      );
    }

    if (type === 'ASSET_GRPO_CREATED') {
      return (
        <div className="bg-cyan-50 p-3 rounded-md border border-cyan-200 cursor-pointer hover:bg-cyan-100"
          onClick={(e) => handleActionClick(e, '/asset-management/invoice')}>
          <p className="text-[11px] sm:text-xs font-medium text-cyan-900 mb-2">{message}</p>
          <button
            onClick={(e) => handleActionClick(e, '/asset-management/invoice')}
            className="text-xs bg-cyan-600 text-white px-3 py-1.5 rounded-md hover:bg-cyan-700 flex items-center shadow-sm"
          >
            🧾 Create A/P Invoice
          </button>
        </div>
      );
    }

    if (type === 'ASSET_INVOICE_CREATED') {
      return (
        <div className="bg-orange-50 p-3 rounded-md border border-orange-200 cursor-pointer hover:bg-orange-100"
          onClick={(e) => handleActionClick(e, '/asset-management/invoice')}>
          <p className="text-[11px] sm:text-xs font-medium text-orange-900 mb-2">{message}</p>
          <button
            onClick={(e) => handleActionClick(e, '/asset-management/invoice')}
            className="text-xs bg-orange-600 text-white px-3 py-1.5 rounded-md hover:bg-orange-700 flex items-center shadow-sm"
          >
            💳 Mark Invoice Paid
          </button>
        </div>
      );
    }

    if (type === 'ASSET_INVOICE_PAID') {
      return (
        <div className="bg-emerald-50 p-3 rounded-md border border-emerald-200">
          <p className="text-[11px] sm:text-xs font-medium text-emerald-900">{message}</p>
        </div>
      );
    }

    if (type === 'ASSET_DECOMMISSIONED') {
      return (
        <div className="bg-rose-50 p-3 rounded-md border border-rose-200 cursor-pointer hover:bg-rose-100"
          onClick={(e) => handleActionClick(e, '/asset-management/register')}>
          <p className="text-[11px] sm:text-xs font-medium text-rose-900 mb-2">{message}</p>
          <button
            onClick={(e) => handleActionClick(e, '/asset-management/register')}
            className="text-xs bg-rose-600 text-white px-3 py-1.5 rounded-md hover:bg-rose-700 flex items-center shadow-sm"
          >
            🗑️ View Asset Register
          </button>
        </div>
      );
    }

    // Default rendering for unhandled specific roles/types
    return (
      <p className="text-[11px] sm:text-xs text-slate-700 dark:text-slate-300 leading-snug sm:leading-relaxed break-words">
        {message}
      </p>
    );
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button 
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Notifications"
        aria-expanded={isOpen}
        className="p-1.5 sm:p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors relative focus:outline-none cursor-pointer"
      >
        <Bell className="w-[18px] h-[18px] sm:w-5 sm:h-5 text-slate-600 dark:text-slate-300 hover:text-indigo-600 dark:hover:text-indigo-400" />
        {unreadCount > 0 && (
          <span className={`absolute top-1 right-1 w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full border border-white dark:border-slate-900 animate-pulse ${hasUnreadSecurityAlert ? 'bg-rose-600 dark:bg-rose-500' : 'bg-indigo-600 dark:bg-indigo-500'}`}></span>
        )}
      </button>

      {isOpen && (
        <div className="absolute top-full mt-2 -right-10 w-[min(300px,calc(100vw-16px))] sm:right-0 sm:mt-2.5 sm:w-[370px] md:w-[400px] bg-white/95 dark:bg-slate-900/95 backdrop-blur-md rounded-2xl shadow-2xl border border-slate-200/70 dark:border-slate-800 z-[1100] flex flex-col max-h-[75vh] sm:max-h-[80vh] overflow-hidden">
          {/* Header Bar */}
          <div className="px-3 py-2 sm:px-4 sm:py-2.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/60 dark:bg-slate-950/30 shrink-0">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <h3 className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100 truncate">Notifications</h3>
              {unreadCount > 0 && (
                <span className="bg-indigo-100 dark:bg-indigo-900/40 text-indigo-700 dark:text-indigo-300 text-[9.5px] sm:text-[10.5px] px-1.5 sm:px-2 py-0.5 rounded-full font-bold whitespace-nowrap shrink-0">
                  {unreadCount} new
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {user?.role === 'MAIN_MASTER' && (
                <button
                  type="button"
                  onClick={toggleSecurityMute}
                  title={isSecurityMuted ? 'Unmute security alert chime' : 'Mute security alert chime'}
                  aria-label={isSecurityMuted ? 'Unmute security alert chime' : 'Mute security alert chime'}
                  className={`p-1 rounded-md border transition-colors cursor-pointer ${
                    isSecurityMuted
                      ? 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700'
                      : 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-800/60'
                  }`}
                >
                  {isSecurityMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
              )}
              {unreadCount > 0 && (
                <button 
                  type="button"
                  onClick={handleMarkAllRead} 
                  className="text-[10px] sm:text-xs text-indigo-700 dark:text-indigo-300 hover:bg-indigo-100 dark:hover:bg-indigo-900/40 font-semibold transition-colors bg-indigo-50 dark:bg-indigo-950/40 px-2 py-0.5 sm:py-1 rounded-md border border-indigo-200/70 dark:border-indigo-800/60 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <span className="sm:hidden">Mark all</span>
                  <span className="hidden sm:inline">Mark all as read</span>
                </button>
              )}
            </div>
          </div>
          
          <div className="flex-1 overflow-y-auto overflow-x-hidden scrollbar-thin scrollbar-thumb-slate-200 dark:scrollbar-thumb-slate-700 max-h-[56vh] sm:max-h-[55vh]">
            {visibleNotifications.length === 0 ? (
              <div className="p-7 sm:p-10 text-center text-slate-400 dark:text-slate-500 flex flex-col items-center justify-center">
                <Bell className="w-8 h-8 sm:w-10 sm:h-10 mb-2 opacity-25 text-indigo-500" />
                <p className="text-xs sm:text-sm font-medium">All caught up!</p>
                <p className="text-[10.5px] sm:text-xs mt-1 text-slate-500">No notifications available</p>
              </div>
            ) : (
              visibleNotifications.map((notif) => {
                const isReturned = notif.type === 'GRN_SUBMITTED' && (notif.metadata?.confirmation_status === 'Returned' || notif.metadata?.confirmation_status === 'RETURNED');
                const isLabMuted = isReturned && user?.role === 'LAB_ASSISTANT';
                const isUnread = !notif.seenAt && !isLabMuted;
                
                return (
                  <div 
                    key={notif.id}
                    onClick={() => handleOpen(notif)}
                    className={`p-2.5 sm:p-3.5 border-b border-slate-100 dark:border-slate-800/60 hover:bg-indigo-50/20 dark:hover:bg-slate-800/40 cursor-pointer transition-colors flex flex-col gap-1.5 sm:gap-2 relative min-w-0 ${isUnread ? 'bg-indigo-50/25 dark:bg-indigo-950/15 border-l-[3px] border-l-indigo-600 dark:border-l-indigo-500' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full min-w-0">
                      <span className={`inline-block text-[8px] sm:text-[9px] font-bold px-1.5 sm:px-2 py-0.5 rounded uppercase tracking-wider border truncate max-w-[60%] ${PhaseColors[notif.type] || 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border-slate-200 dark:border-slate-700'}`}>
                        {notif.type.replace(/_/g, ' ')}
                      </span>
                      <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 text-slate-400 dark:text-slate-500">
                        <span className="text-[9.5px] sm:text-[10px] font-medium whitespace-nowrap" title={new Date(notif.eventAt).toLocaleString()}>
                          {relativeTime(notif.eventAt)}
                        </span>
                        {isAdmin && !String(notif.id).startsWith('upcoming-delivery-') && (
                          <button
                            type="button"
                            onClick={(e) => handleOpenViewsTimeline(e, notif)}
                            title="See who viewed this notification"
                            className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-slate-100 hover:bg-indigo-50 text-slate-600 hover:text-indigo-700 dark:bg-slate-800 dark:hover:bg-indigo-950/50 dark:text-slate-300 dark:hover:text-indigo-300 border border-slate-200 dark:border-slate-700 text-[9px] font-bold cursor-pointer transition-colors"
                          >
                            <Eye className="w-2.5 h-2.5" />
                            <span>{Number(notif.viewCount || 0)}</span>
                          </button>
                        )}
                        {notif.seenAt ? (
                          <div className="flex items-center text-emerald-500 shrink-0" title={`Seen at ${new Date(notif.seenAt).toLocaleString()}`}>
                            <span className="hidden sm:inline text-[9px] mr-1 opacity-75">{new Date(notif.seenAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
                            <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                          </div>
                        ) : (
                          <Circle className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-slate-300 dark:text-slate-600 shrink-0" />
                        )}
                      </div>
                    </div>
                    
                    <div className="text-slate-700 dark:text-slate-300 text-[11px] sm:text-xs leading-snug sm:leading-relaxed break-words min-w-0">
                      {renderNotificationContent(notif)}
                    </div>

                    {isAdmin && !String(notif.id).startsWith('upcoming-delivery-') && Array.isArray(notif.viewers) && notif.viewers.length > 0 && (
                      <button
                        type="button"
                        onClick={(e) => handleOpenViewsTimeline(e, notif)}
                        className="flex flex-wrap items-center gap-1 text-[9.5px] text-slate-500 dark:text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-300 cursor-pointer text-left"
                      >
                        <Eye className="w-2.5 h-2.5 text-emerald-500 shrink-0" />
                        <span className="truncate max-w-full">
                          Seen by {notif.viewers.slice(0, 3).map(v => v.userName).join(', ')}
                          {Number(notif.viewCount || 0) > 3 ? ` +${Number(notif.viewCount) - 3} more` : ''}
                        </span>
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div className="px-3 py-1.5 sm:px-4 sm:py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/20 text-center shrink-0">
            <button 
              type="button"
              onClick={(e) => handleActionClick(e, '/notifications')} 
              className="text-[11px] sm:text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 transition-colors inline-flex items-center gap-1.5 py-1 px-2.5 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 rounded-lg cursor-pointer"
            >
              View all notifications
              <ExternalLink className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
            </button>
          </div>
        </div>
      )}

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

export default NotificationBell;
