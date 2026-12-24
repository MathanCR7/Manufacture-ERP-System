import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Eye, X, Clock, Loader2 } from 'lucide-react';
import { format } from 'date-fns';
import { NOTIFICATION_PHASE_COLORS as PhaseColors } from '@/config/notifications.config';

const SOURCE_BADGES = {
  MARK_READ: { label: 'Marked Read', cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:border-indigo-500/30' },
  VIEW_DETAILS: { label: 'Opened Details', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30' },
  MARK_ALL: { label: 'Mark All Read', cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-500/15 dark:text-sky-300 dark:border-sky-500/30' },
  LEGACY: { label: 'Seen (Legacy)', cls: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700' },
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

export function NotificationViewsModal({ open, loading, data, error, onClose }) {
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

  const modal = (
    <div
      data-views-modal="true"
      className="fixed inset-0 z-[1400] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-2 sm:p-4"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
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

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : modal;
}

export default NotificationViewsModal;
