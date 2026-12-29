import { Outlet } from 'react-router-dom';
import CustomerPortalProvider from '../context/CustomerPortalProvider';
import CustomerPortalSidebar from '../components/CustomerPortalSidebar';
import CustomerPortalHeader from '../components/CustomerPortalHeader';
import CustomerPortalModals from '../components/CustomerPortalModals';

/**
 * Nested layout shell for ALL authenticated pages under /customer-portal/*.
 * Provides the shared state context, fixed blue icon rail sidebar,
 * rounded gradient hero header with Universal Search ONLY, and shared modals.
 */
export default function CustomerPortalLayout() {
  return (
    <CustomerPortalProvider>
      <div className="min-h-screen w-full bg-[#EEF2F7] dark:bg-[#07111F] text-slate-900 dark:text-slate-100 flex transition-colors">
        <CustomerPortalSidebar />
        <div className="flex-1 min-w-0 flex flex-col p-2.5 sm:p-3.5 lg:p-4 gap-3.5 pb-20 lg:pb-6">
          <CustomerPortalHeader />
          <main className="flex-1 min-w-0 flex flex-col">
            <Outlet />
          </main>
        </div>
        <CustomerPortalModals />
      </div>
    </CustomerPortalProvider>
  );
}
