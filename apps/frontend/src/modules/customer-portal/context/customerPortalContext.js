import { createContext, useContext } from 'react';

export const CustomerPortalContext = createContext(null);

export function useCustomerPortal() {
  const ctx = useContext(CustomerPortalContext);
  if (!ctx) {
    throw new Error('useCustomerPortal must be used inside <CustomerPortalProvider />');
  }
  return ctx;
}
