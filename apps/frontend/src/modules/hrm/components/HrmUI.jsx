import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, LogIn, LogOut } from 'lucide-react';
import { getFileUrl, getInitials, fmtSecondsHMS } from '../utils/hrmUtils';

export const STATUS_STYLES = {
  CHECKED_IN: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  PRESENT: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  APPROVED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  VERIFIED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  RESOLVED: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800/70',
  ISSUED: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800/70',
  OPEN: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/70',
  HOLIDAY: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70',
  ON_DUTY: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/70',
  LEAVE: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/70',
  TODAY: 'bg-blue-600 text-white border-blue-600',
  IN_PROGRESS: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/70',
  SUBMITTED: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800/70',
  WEEKEND: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
  LATE: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800/70',
  HALF_DAY: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800/70',
  ON_HOLD: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800/70',
  YET_TO_CHECK_IN: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
  ABSENT: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
  REJECTED: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
  FLAGGED: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
  DAMAGED: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800/70',
  CHECKED_OUT: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  UPCOMING: 'bg-slate-50 text-slate-500 border-slate-200 dark:bg-slate-800/70 dark:text-slate-400 dark:border-slate-700',
  PREBOARDING: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800/70',
  DRAFT: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  CANCELLED: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  RETURNED: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  CLOSED: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700',
  OVERTIME: 'bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800/70',
};

const KPI_TONES = {
  indigo: 'from-indigo-500/10 to-violet-500/5 border-indigo-200/70 dark:border-indigo-900/50 text-indigo-600 dark:text-indigo-400',
  emerald: 'from-emerald-500/10 to-teal-500/5 border-emerald-200/70 dark:border-emerald-900/50 text-emerald-600 dark:text-emerald-400',
  amber: 'from-amber-500/10 to-orange-500/5 border-amber-200/70 dark:border-amber-900/50 text-amber-600 dark:text-amber-400',
  rose: 'from-rose-500/10 to-pink-500/5 border-rose-200/70 dark:border-rose-900/50 text-rose-600 dark:text-rose-400',
  sky: 'from-sky-500/10 to-cyan-500/5 border-sky-200/70 dark:border-sky-900/50 text-sky-600 dark:text-sky-400',
  violet: 'from-violet-500/10 to-purple-500/5 border-violet-200/70 dark:border-violet-900/50 text-violet-600 dark:text-violet-400',
  slate: 'from-slate-500/10 to-slate-500/5 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400',
};

export function HrmStatusBadge({ status, label, className = '' }) {
  const key = String(status || '').toUpperCase().replace(/[\s-]+/g, '_');
  const style = STATUS_STYLES[key] || STATUS_STYLES.DRAFT;
  const text = label || String(status || '—').replace(/_/g, ' ');
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${style} ${className}`}>
      {key === 'CHECKED_IN' && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />}
      {text}
    </span>
  );
}

export function HrmAvatar({ name, photo, size = 'md', className = '' }) {
  const [imgErr, setImgErr] = useState(false);
  const sizeClass = {
    xs: 'h-7 w-7 text-[10px]',
    sm: 'h-8 w-8 text-[11px]',
    md: 'h-10 w-10 text-xs',
    lg: 'h-11 w-11 text-sm',
    xl: 'h-14 w-14 text-base',
  }[size] || 'h-10 w-10 text-xs';

  if (photo && !imgErr) {
    return (
      <img
        src={getFileUrl(photo)}
        alt={name || 'Employee'}
        onError={() => setImgErr(true)}
        className={`${sizeClass} rounded-full object-cover border border-slate-200 dark:border-slate-700 shrink-0 ${className}`}
      />
    );
  }
  return (
    <div
      className={`${sizeClass} rounded-full bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700 font-bold flex items-center justify-center shrink-0 ${className}`}
    >
      {getInitials(name)}
    </div>
  );
}

/**
 * Clean executive CRM-style header bar (no loud rainbow/purple banner background).
 */
export function HrmPageHeader({ icon: Icon, title, subtitle, badge = 'HRM', rightContent }) {
  return (
    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 sm:px-4 py-2.5 shadow-sm">
      <div className="flex items-center gap-2.5 min-w-0">
        {Icon && (
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-700 border border-slate-200/80 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700">
            <Icon className="h-4 w-4" />
          </div>
        )}
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-sm sm:text-[15px] font-bold tracking-tight text-slate-900 dark:text-white truncate">
              {title}
            </span>
            {badge && (
              <span className="rounded-md bg-blue-50 border border-blue-200/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:bg-blue-950/60 dark:border-blue-800/70 dark:text-blue-300">
                {badge}
              </span>
            )}
          </div>
          {subtitle && (
            <p className="text-[11.5px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
      </div>
      {rightContent && (
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {rightContent}
        </div>
      )}
    </div>
  );
}

/**
 * CRM-style segmented pill switcher inside soft gray track.
 */
export function HrmSegmentedTabs({ tabs, active, onChange, className = '' }) {
  return (
    <div className={`inline-flex flex-nowrap items-center gap-0.5 p-1 rounded-full bg-slate-100/95 dark:bg-slate-800/90 max-w-full overflow-x-auto scrollbar-thin ${className}`}>
      {tabs.map((tab) => {
        const isActive = active === tab.value;
        return (
          <button
            key={tab.value}
            type="button"
            onClick={() => onChange(tab.value)}
            className={`h-7 px-3.5 rounded-full text-xs whitespace-nowrap transition-colors cursor-pointer shrink-0 flex items-center gap-1.5 ${
              isActive
                ? 'bg-white dark:bg-slate-950 text-blue-600 dark:text-blue-400 font-bold shadow-sm'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium'
            }`}
          >
            {tab.label}
            {typeof tab.count === 'number' && tab.count > 0 && (
              <span className={`inline-flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-bold ${isActive ? 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300' : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'}`}>
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Clean enterprise underline tabs.
 */
export function HrmUnderlineTabs({ tabs, active, onChange, className = '' }) {
  return (
    <div className={`flex items-center gap-5 border-b border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-thin ${className}`}>
      {tabs.map((tab) => {
        const isActive = active === tab.value;
        return (
          <button
            key={tab.value}
            type="button"
            onClick={() => onChange(tab.value)}
            className={`relative whitespace-nowrap pb-2.5 text-xs sm:text-[13px] font-semibold transition-colors cursor-pointer flex items-center gap-1.5 shrink-0 ${
              isActive
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
            }`}
          >
            {tab.label}
            {typeof tab.count === 'number' && tab.count > 0 && (
              <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${isActive ? 'bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300' : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'}`}>
                {tab.count}
              </span>
            )}
            {isActive && (
              <motion.span
                layoutId="hrm-underline-indicator"
                className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-blue-600 dark:bg-blue-400"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Refined CRM-style tonal KPI card.
 */
export function HrmKpiCard({ label, value, sub, icon: Icon, accent = 'indigo', valueClassName = '', onClick }) {
  const tone = KPI_TONES[accent] || KPI_TONES.indigo;
  const Wrapper = onClick ? 'button' : 'div';
  return (
    <Wrapper
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`text-left w-full rounded-xl border bg-gradient-to-br p-3.5 transition-all bg-white dark:bg-slate-900 ${tone} ${onClick ? 'hover:shadow-md hover:-translate-y-0.5 cursor-pointer' : ''} min-w-0`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 truncate">
            {label}
          </p>
          <p className={`mt-1 text-lg sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white tabular-nums truncate ${valueClassName}`}>
            {value}
          </p>
          {sub && (
            <p className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">
              {sub}
            </p>
          )}
        </div>
        {Icon && (
          <div className="h-9 w-9 rounded-lg bg-white/85 dark:bg-slate-800/85 border border-slate-200/70 dark:border-slate-700/70 flex items-center justify-center shrink-0">
            <Icon className="h-4 w-4" />
          </div>
        )}
      </div>
    </Wrapper>
  );
}

export function useElapsedSeconds(isCheckedIn, activeCheckInTime, baseCompletedMinutes = 0) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!isCheckedIn) return undefined;
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, [isCheckedIn]);

  const activeSecs = isCheckedIn && activeCheckInTime
    ? Math.max(0, Math.floor((nowMs - new Date(activeCheckInTime).getTime()) / 1000))
    : 0;
  return {
    activeSeconds: activeSecs,
    totalTodaySeconds: Math.max(0, Math.round(Number(baseCompletedMinutes || 0) * 60)) + activeSecs,
  };
}

/**
 * Clean Check-in / Check-out button:
 * - Before Check-in: Clean emerald Check-in button
 * - Once Checked In: Emerald green status pill + Red Check out button with live timer
 */
export function HrmCheckInActionButton({ isCheckedIn, activeLog, onClick }) {
  const { activeSeconds } = useElapsedSeconds(isCheckedIn, activeLog?.checkIn, 0);

  if (isCheckedIn) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 h-8 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-[11px] font-bold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
          Checked In
        </span>
        <button
          type="button"
          onClick={onClick}
          className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-rose-600 px-3 text-xs font-bold text-white hover:bg-rose-700 transition-colors cursor-pointer"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Check out</span>
          <span className="font-mono text-[10.5px] bg-white/20 px-1.5 py-0.5 rounded">
            {fmtSecondsHMS(activeSeconds).replace(/\s/g, '')}
          </span>
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 h-8 rounded-lg bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-700 transition-colors cursor-pointer"
    >
      <LogIn className="h-3.5 w-3.5" />
      <span>Check-in</span>
    </button>
  );
}

export function HrmModal({ open, onClose, title, subtitle, maxWidth = 'max-w-2xl', children, footer }) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[1000] flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4 backdrop-blur-sm"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.97, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className={`flex max-h-[92vh] w-full ${maxWidth} flex-col overflow-hidden rounded-t-2xl sm:rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900`}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 bg-slate-50/90 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-950/90 shrink-0">
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">{title}</h2>
                {subtitle && <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-white cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 scrollbar-thin text-xs">{children}</div>
            {footer && (
              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50/80 px-4 sm:px-5 py-3 dark:border-slate-800 dark:bg-slate-950/60 shrink-0">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function HrmEmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/60 px-6 py-10 text-center dark:border-slate-800 dark:bg-slate-900/40">
      {Icon && (
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 text-slate-500 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700">
          <Icon className="h-5 w-5" />
        </div>
      )}
      <h3 className="text-sm font-bold text-slate-800 dark:text-slate-200">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-xs text-slate-500 dark:text-slate-400">{description}</p>}
      {action && <div className="mt-3.5">{action}</div>}
    </div>
  );
}
