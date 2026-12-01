import axios from 'axios';
import useCustomerPortalStore from '../app/store/customerPortalStore';

export const customerApi = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:5000/api',
});

customerApi.interceptors.request.use(
  (config) => {
    const token = useCustomerPortalStore.getState().token;
    if (token) {
      config.headers['Authorization'] = `Bearer ${token}`;
    }
    return config;
  },
  (error) => Promise.reject(error)
);

customerApi.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    if (status === 401 || status === 403) {
      const msg = String(error.response?.data?.error || '').toLowerCase();
      if (status === 401 || msg.includes('token') || msg.includes('session') || msg.includes('deactivated')) {
        useCustomerPortalStore.getState().clearSession();
        if (!window.location.pathname.startsWith('/customer-portal/login')) {
          window.location.href = '/customer-portal/login';
        }
      }
    }
    return Promise.reject(error);
  }
);
