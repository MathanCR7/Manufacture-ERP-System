let cashfreeSdkPromise = null;

/**
 * Lazily loads the official Cashfree JS SDK v3 (https://sdk.cashfree.com/js/v3/cashfree.js)
 * once on demand so the initial portal bundle stays fast and lightweight.
 */
export function loadCashfreeSdk(mode = 'sandbox') {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Cashfree checkout requires a browser environment.'));
  }

  const normalizedMode = String(mode || 'sandbox').toLowerCase() === 'production' ? 'production' : 'sandbox';

  if (typeof window.Cashfree === 'function') {
    return Promise.resolve(window.Cashfree({ mode: normalizedMode }));
  }

  if (!cashfreeSdkPromise) {
    cashfreeSdkPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-cashfree-sdk="v3"]');
      if (existing) {
        existing.addEventListener('load', () => resolve(true));
        existing.addEventListener('error', () => {
          cashfreeSdkPromise = null;
          reject(new Error('Failed to load Cashfree SDK.'));
        });
        return;
      }

      const script = document.createElement('script');
      script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
      script.async = true;
      script.dataset.cashfreeSdk = 'v3';
      script.onload = () => resolve(true);
      script.onerror = () => {
        cashfreeSdkPromise = null;
        reject(new Error('Unable to load Cashfree Payment Gateway SDK. Check internet connection or try COD / Bank Transfer.'));
      };
      document.head.appendChild(script);
    });
  }

  return cashfreeSdkPromise.then(() => {
    if (typeof window.Cashfree !== 'function') {
      cashfreeSdkPromise = null;
      throw new Error('Cashfree SDK loaded without exposing window.Cashfree.');
    }
    return window.Cashfree({ mode: normalizedMode });
  });
}
