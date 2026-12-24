import { lazy, Suspense } from 'react';
import { Route, Routes, Navigate, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { api } from '@/lib/axios';

// Route-level code splitting so each CRM page only downloads its own chunk
const CrmDashboardPage = lazy(() => import('./pages/CrmDashboardPage'));
const CrmLeadsPage = lazy(() => import('./pages/CrmLeadsPage'));
const CrmLeadFormPage = lazy(() => import('./pages/CrmLeadFormPage'));
const CrmContactsPage = lazy(() => import('./pages/CrmContactsPage'));
const CrmContactFormPage = lazy(() => import('./pages/CrmContactFormPage'));
const CrmAccountsPage = lazy(() => import('./pages/CrmAccountsPage'));
const CrmAccountFormPage = lazy(() => import('./pages/CrmAccountFormPage'));
const CrmCustomersPage = lazy(() => import('./pages/CrmCustomersPage'));
const CrmOpportunitiesPage = lazy(() => import('./pages/CrmOpportunitiesPage'));
const CrmDealFormPage = lazy(() => import('./pages/CrmDealFormPage'));
const CrmRecordDetailPage = lazy(() => import('./pages/CrmRecordDetailPage'));
const CrmDocumentsPage = lazy(() => import('./pages/CrmDocumentsPage'));
const CrmEnquiriesPage = lazy(() => import('./pages/CrmEnquiriesPage'));
const CrmCampaignsPage = lazy(() => import('./pages/CrmCampaignsPage'));
const CrmCampaignFormPage = lazy(() => import('./pages/CrmCampaignFormPage'));
const CrmTasksPage = lazy(() => import('./pages/CrmTasksPage'));
const CrmTaskFormPage = lazy(() => import('./pages/CrmTaskFormPage'));
const CrmMeetingsPage = lazy(() => import('./pages/CrmMeetingsPage'));
const CrmCallsPage = lazy(() => import('./pages/CrmCallsPage'));
const CrmGuideTour = lazy(() => import('./components/CrmGuideTour'));

function CrmRouteFallback() {
  return (
    <div className="py-20 flex items-center justify-center gap-2 text-xs text-slate-400">
      <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
      <span>Loading CRM...</span>
    </div>
  );
}

/**
 * Self-contained CRM Module shell rendered inside the existing ERP AppShell.
 * Navigation lives inside the grouped CRM sidebar dropdown (no top scrolling bar).
 */
export default function CRMModule() {
  const { pathname } = useLocation();
  // /crm/documents uses Google Drive exclusively and does not need CRM bootstrap data
  const skipBootstrap = /^\/crm\/documents(\/|$)/i.test(pathname);

  const { data: bootstrap } = useQuery({
    queryKey: ['crm-bootstrap'],
    queryFn: async () => (await api.get('/crm/bootstrap')).data,
    staleTime: 60 * 1000,
    enabled: !skipBootstrap,
  });

  return (
    <div className="w-full max-w-full px-1 sm:px-1.5 lg:px-2 pb-4 min-h-full">
      <Suspense fallback={<CrmRouteFallback />}>
        <Routes>
          <Route index element={<CrmDashboardPage bootstrap={bootstrap} />} />
          <Route path="dashboard" element={<CrmDashboardPage bootstrap={bootstrap} />} />
          <Route path="leads" element={<CrmLeadsPage bootstrap={bootstrap} />} />
          <Route path="leads/create" element={<CrmLeadFormPage bootstrap={bootstrap} />} />
          <Route path="leads/:id/edit" element={<CrmLeadFormPage bootstrap={bootstrap} />} />
          <Route path="leads/:id" element={<CrmRecordDetailPage entityType="lead" />} />
          <Route path="contacts" element={<CrmContactsPage bootstrap={bootstrap} />} />
          <Route path="contacts/create" element={<CrmContactFormPage bootstrap={bootstrap} />} />
          <Route path="contacts/:id/edit" element={<CrmContactFormPage bootstrap={bootstrap} />} />
          <Route path="contacts/:id" element={<CrmRecordDetailPage entityType="contact" />} />
          <Route path="accounts" element={<CrmAccountsPage bootstrap={bootstrap} />} />
          <Route path="accounts/create" element={<CrmAccountFormPage bootstrap={bootstrap} />} />
          <Route path="accounts/:id/edit" element={<CrmAccountFormPage bootstrap={bootstrap} />} />
          <Route path="accounts/:id" element={<CrmRecordDetailPage entityType="account" />} />
          <Route path="customers" element={<CrmCustomersPage bootstrap={bootstrap} />} />
          <Route path="customers/:id" element={<CrmCustomersPage bootstrap={bootstrap} />} />
          <Route path="deals" element={<CrmOpportunitiesPage bootstrap={bootstrap} />} />
          <Route path="deals/create" element={<CrmDealFormPage bootstrap={bootstrap} />} />
          <Route path="deals/:id/edit" element={<CrmDealFormPage bootstrap={bootstrap} />} />
          <Route path="deals/:id" element={<CrmRecordDetailPage entityType="deal" />} />
          <Route path="opportunities" element={<CrmOpportunitiesPage bootstrap={bootstrap} />} />
          <Route path="opportunities/create" element={<CrmDealFormPage bootstrap={bootstrap} />} />
          <Route path="opportunities/:id/edit" element={<CrmDealFormPage bootstrap={bootstrap} />} />
          <Route path="opportunities/:id" element={<CrmRecordDetailPage entityType="deal" />} />
          <Route path="documents" element={<CrmDocumentsPage />} />
          <Route path="enquiries" element={<CrmEnquiriesPage bootstrap={bootstrap} />} />
          <Route path="activities" element={<CrmCampaignsPage bootstrap={bootstrap} />} />
          <Route path="activities/create" element={<CrmCampaignFormPage bootstrap={bootstrap} />} />
          <Route path="activities/:id/edit" element={<CrmCampaignFormPage bootstrap={bootstrap} />} />
          <Route path="activities/:id" element={<CrmRecordDetailPage entityType="campaign" />} />
          <Route path="campaigns" element={<CrmCampaignsPage bootstrap={bootstrap} />} />
          <Route path="campaigns/create" element={<CrmCampaignFormPage bootstrap={bootstrap} />} />
          <Route path="campaigns/:id/edit" element={<CrmCampaignFormPage bootstrap={bootstrap} />} />
          <Route path="campaigns/:id" element={<CrmRecordDetailPage entityType="campaign" />} />
          <Route path="tasks" element={<CrmTasksPage bootstrap={bootstrap} />} />
          <Route path="tasks/create" element={<CrmTaskFormPage bootstrap={bootstrap} />} />
          <Route path="tasks/:id/edit" element={<CrmTaskFormPage bootstrap={bootstrap} />} />
          <Route path="meetings" element={<CrmMeetingsPage bootstrap={bootstrap} />} />
          <Route path="calls" element={<CrmCallsPage bootstrap={bootstrap} />} />
          <Route path="*" element={<Navigate to="/crm" replace />} />
        </Routes>
      </Suspense>
      {!skipBootstrap && bootstrap?.currentUser?.id && (
        <Suspense fallback={null}>
          <CrmGuideTour bootstrap={bootstrap} />
        </Suspense>
      )}
    </div>
  );
}
