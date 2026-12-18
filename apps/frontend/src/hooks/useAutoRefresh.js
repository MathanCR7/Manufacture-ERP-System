import { useEffect, useRef } from 'react';

/**
 * Runs a silent background refresh callback on a fixed interval (when tab is visible)
 * and immediately whenever the browser window regains focus or becomes visible.
 */
export function useAutoRefresh(callback, intervalMs = 30000, enabled = true) {
  const savedCallback = useRef(callback);

  useEffect(() => {
    savedCallback.current = callback;
  }, [callback]);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return undefined;

    const triggerRefresh = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      savedCallback.current?.();
    };

    const intervalId = window.setInterval(triggerRefresh, intervalMs);
    window.addEventListener('focus', triggerRefresh);
    document?.addEventListener('visibilitychange', triggerRefresh);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', triggerRefresh);
      document?.removeEventListener('visibilitychange', triggerRefresh);
    };
  }, [intervalMs, enabled]);
}
