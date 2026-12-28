import axios from 'axios';
import useAuthStore from '../app/store/authStore';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
});

const isSupervisorAllowedMutation = (config) => {
  const method = config.method?.toUpperCase();
  if (!method || ['GET', 'HEAD', 'OPTIONS'].includes(method)) return true;

  const url = config.url || '';
  const cleanUrl = url.split('?')[0];

  // CRM: Supervisors can view all data and create / edit / update records
  if (['POST', 'PUT', 'PATCH'].includes(method) && /^\/?crm(\/|$)/.test(cleanUrl)) {
    return true;
  }

  // HRM: View-only everywhere EXCEPT self check-in/out, own leave apply/edit/delete, and leave approve/reject
  // Other ERP modules: View-only except logout, profile/password request, notifications seen
  const allowedPatterns = [
    /^\/?auth\/logout$/,
    /^\/?attendance\/check-in$/,
    /^\/?attendance\/check-out$/,
    /^\/?hrm\/attendance\/check-in$/,
    /^\/?hrm\/attendance\/check-out$/,
    /^\/?hrm\/leave-requests$/,
    /^\/?hrm\/leave-requests\/[^/]+$/,
    /^\/?hrm\/leave-requests\/[^/]+\/review$/,
    /^\/?hrm\/announcements$/,
    /^\/?hrm\/announcements\/mark-viewed$/,
    /^\/?hrm\/announcements\/[^/]+\/view$/,
    /^\/?users\/profile$/,
    /^\/?users\/request-password-change$/,
    /^\/?notifications\/seen-all$/,
    /^\/?notifications\/[^/]+\/seen$/
  ];

  return allowedPatterns.some(pattern => pattern.test(cleanUrl));
};

const isTokenExpired = (token) => {
  if (!token) return true;
  try {
    const base64Url = token.split('.')[1];
    if (!base64Url) return true;
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    const { exp } = JSON.parse(jsonPayload);
    if (!exp) return false;
    return Date.now() >= exp * 1000;
  } catch {
    return false;
  }
};

api.interceptors.request.use(
  (config) => {
    const token = useAuthStore.getState().token;
    if (token) {
      if (isTokenExpired(token)) {
        useAuthStore.getState().clearAuth();
        if (window.location.pathname !== '/login') {
          window.location.href = '/login';
        }
        return Promise.reject(new Error('Token expired'));
      }
      config.headers['Authorization'] = `Bearer ${token}`;
    }

    const user = useAuthStore.getState().user;
    if (user?.role === 'SUPERVISOR' && !isSupervisorAllowedMutation(config)) {
      const err = new Error('View-only Mode: Supervisors are not allowed to make edits.');
      err.response = {
        status: 403,
        data: { error: 'View-only Mode: Supervisors are not allowed to make edits.' }
      };
      return Promise.reject(err);
    }

    return config;
  },
  (error) => Promise.reject(error)
);

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const errorCode = error.response?.data?.code || '';
    const errorMessage = error.response?.data?.error || error.response?.data?.message || '';
    const errorContact = error.response?.data?.contact || null;
    const reqUrl = String(error.config?.url || '');
    const isLoginRequest = reqUrl.includes('/auth/login');
    const isAccountOrBillingBlock =
      errorCode === 'ACCOUNT_DEACTIVATED' || String(errorCode).startsWith('BILLING_');

    const isUnauthorizedOrExpired =
      !isLoginRequest &&
      (status === 401 ||
        (status === 403 && isAccountOrBillingBlock) ||
        (status === 403 && typeof errorMessage === 'string' && (
          errorMessage.toLowerCase().includes('expired token') ||
          errorMessage.toLowerCase().includes('invalid token') ||
          errorMessage.toLowerCase().includes('no token provided')
        )));

    if (isUnauthorizedOrExpired) {
      try {
        if (isAccountOrBillingBlock) {
          sessionStorage.setItem('leonex_logout_code', errorCode);
          sessionStorage.setItem(
            'leonex_logout_reason',
            errorMessage ||
              (errorCode === 'ACCOUNT_DEACTIVATED'
                ? 'Your account has been deactivated. Please contact the administrator to renew or reactivate access.'
                : 'Subscription renewal required. Please contact the administrator.')
          );
          if (errorContact) {
            sessionStorage.setItem('leonex_logout_contact', JSON.stringify(errorContact));
          } else {
            sessionStorage.removeItem('leonex_logout_contact');
          }
        } else if (
          errorCode === 'PASSWORD_CHANGED_SESSION_REVOKED' ||
          (typeof errorMessage === 'string' && errorMessage.toLowerCase().includes('password was updated'))
        ) {
          sessionStorage.setItem('leonex_logout_code', errorCode || 'PASSWORD_CHANGED_SESSION_REVOKED');
          sessionStorage.setItem(
            'leonex_logout_reason',
            errorMessage || 'Your password was updated. Please sign in again with your new password.'
          );
          sessionStorage.removeItem('leonex_logout_contact');
        }
      } catch {}
      useAuthStore.getState().clearAuth();
      if (window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);
