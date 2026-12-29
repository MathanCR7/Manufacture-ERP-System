import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Bell, BellRing, X, ArrowRight, Check } from 'lucide-react';
import { useCustomerPortal } from '../context/customerPortalContext';

const AUTO_CLOSE_MS = 4000;

/**
 * Cookie-backed popup alert screen for the HORECA Customer Store Portal.
 * - Shows ONLY the latest unseen notification when a new alert arrives.
 * - Once viewed/clicked/dismissed (or bell opened), saved in cookie so it won't re-appear.
 * - Auto-closes after 4s (paused on hover); if left unseen, re-reminds after 4 hours.
 */
export default function CustomerPortalNotificationPopup() {
  const {
    notificationAlert,
    markNotificationAlertShown,
    markAllNotificationsSeen,
    handleSelectOrder
  } = useCustomerPortal();

  const [isHovered, setIsHovered] = useState(false);

  const shouldShow = Boolean(notificationAlert?.shouldShow && notificationAlert?.latestItem);
  const latestItem = notificationAlert?.latestItem || null;
  const latestId = latestItem?.id || '';

  useEffect(() => {
    if (!shouldShow || isHovered || !latestId) return undefined;
    const timer = setTimeout(() => {
      markNotificationAlertShown(latestId);
      setIsHovered(false);
    }, AUTO_CLOSE_MS);
    return () => clearTimeout(timer);
  }, [shouldShow, isHovered, latestId, markNotificationAlertShown]);

  const tone = latestItem?.tone || 'blue';
  const accentBar =
    tone === 'rose'
      ? 'from-rose-500 via-orange-400 to-amber-400'
      : tone === 'emerald'
        ? 'from-emerald-500 via-teal-400 to-cyan-400'
        : 'from-indigo-500 via-violet-500 to-sky-400';

  const iconBg =
    tone === 'rose'
      ? 'bg-rose-100 text-rose-600 dark:bg-rose-950/70 dark:text-rose-300'
      : tone === 'emerald'
        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300'
        : 'bg-indigo-100 text-indigo-600 dark:bg-indigo-950/70 dark:text-indigo-300';

  const isReminder = Boolean(notificationAlert?.isReminder);
  const extraCount = Math.max(0, Number(notificationAlert?.unseenCount || 0) - 1);

  return (
    <AnimatePresence>
      {shouldShow && latestItem && (
        <motion.div
          key={`${latestId}-${isReminder ? 'rem' : 'new'}`}
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -12, scale: 0.96 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          className="fixed top-16 sm:top-[72px] right-3 sm:right-5 z-[115] w-[calc(100vw-24px)] max-w-[360px] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden text-slate-900 dark:text-slate-100"
        >
          <div className="p-3.5 flex items-start gap-3">
            <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconBg}`}>
              {isReminder ? <BellRing className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 flex-wrap mb-1">
                <span
                  className={`px-2 py-0.5 rounded-full text-[9.5px] font-black uppercase tracking-wider ${
                    isReminder
                      ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
                      : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950/70 dark:text-indigo-300'
                  }`}
                >
                  {isReminder ? '4h Reminder' : 'New Alert'}
                </span>
                {latestItem.order?.orderNumber && (
                  <span className="font-mono text-[10.5px] font-bold text-emerald-700 dark:text-emerald-400">
                    {latestItem.order.orderNumber}
                  </span>
                )}
              </div>

              <p className="text-xs font-bold leading-snug text-slate-900 dark:text-white">
                {latestItem.text}
              </p>

              {extraCount > 0 && (
                <p className="text-[10.5px] text-slate-500 dark:text-slate-400 mt-1">
                  +{extraCount} more unseen notification{extraCount > 1 ? 's' : ''} in bell menu
                </p>
              )}

              <div className="flex items-center gap-2 mt-2.5 flex-wrap">
                {latestItem.order && (
                  <button
                    type="button"
                    onClick={() => {
                      markAllNotificationsSeen();
                      handleSelectOrder(latestItem.order);
                    }}
                    className="h-7 px-2.5 rounded-lg bg-[#064635] hover:bg-[#0B5D47] dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    View Order <ArrowRight className="w-3 h-3" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => markAllNotificationsSeen()}
                  className="h-7 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer transition-colors"
                >
                  <Check className="w-3 h-3" /> Got it
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => markAllNotificationsSeen()}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:hover:text-slate-200 dark:hover:bg-slate-800 cursor-pointer shrink-0"
              title="Mark seen & close"
              aria-label="Close notification"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="h-1 w-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            {isHovered ? (
              <div className="h-full w-full bg-amber-400/80" />
            ) : (
              <motion.div
                key={`cp-bar-${latestId}`}
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: AUTO_CLOSE_MS / 1000, ease: 'linear' }}
                style={{ transformOrigin: 'left' }}
                className={`h-full bg-gradient-to-r ${accentBar}`}
              />
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
