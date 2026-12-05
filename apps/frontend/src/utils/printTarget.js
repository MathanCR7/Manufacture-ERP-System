import { useEffect } from 'react';

/**
 * Registers an active scoped print target on document.body while the view/modal
 * is mounted so both button clicks and Ctrl+P / Cmd+P isolate only [data-print-root="true"].
 */
export function usePrintScope(mode, active = true) {
  useEffect(() => {
    if (!active || typeof document === 'undefined') return undefined;

    const applyScope = () => {
      document.body.setAttribute('data-print-active', 'true');
      if (mode) {
        document.body.setAttribute('data-print-mode', mode);
      }
    };

    const clearScope = () => {
      document.body.removeAttribute('data-print-active');
      document.body.removeAttribute('data-print-mode');
    };

    applyScope();
    window.addEventListener('beforeprint', applyScope);
    return () => {
      window.removeEventListener('beforeprint', applyScope);
      clearScope();
    };
  }, [active, mode]);
}

/**
 * Explicitly ensures scoped print attributes are set before invoking native print.
 */
export function triggerScopedPrint(mode) {
  if (typeof document === 'undefined') return;
  document.body.setAttribute('data-print-active', 'true');
  if (mode) {
    document.body.setAttribute('data-print-mode', mode);
  }
  window.print();
}
