import { Outlet } from 'react-router-dom';
import CustomerPortalProvider from '../context/CustomerPortalProvider';
import CustomerPortalSidebar from '../components/CustomerPortalSidebar';
import CustomerPortalHeader from '../components/CustomerPortalHeader';
import CustomerPortalModals from '../components/CustomerPortalModals';

/**
 * Fixed-chrome layout shell for ALL authenticated pages under /customer-portal/*.
 * Both the collapsible sidebar and the compact top header stay fixed at all times
 * while only the main content pane scrolls smoothly beneath them.
 */
export default function CustomerPortalLayout() {
  return (
    <CustomerPortalProvider>
      <div className="flex h-screen overflow-hidden bg-[#F4F6FA] dark:bg-[#07111F] text-slate-900 dark:text-slate-100 transition-colors">
        <CustomerPortalSidebar />
        <div className="flex-1 flex flex-col min-w-0 overflow-hidden relative">
          <CustomerPortalHeader />
          <main className="flex-1 overflow-y-auto overflow-x-hidden p-2 sm:p-2.5 lg:p-3 pb-16 lg:pb-3 flex flex-col">
            <Outlet />
          </main>
        </div>
        <CustomerPortalModals />
      </div>
    </CustomerPortalProvider>
  );
}
