import { Route, Routes, Navigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/axios';
import CrmDashboardPage from './pages/CrmDashboardPage';
import CrmLeadsPage from './pages/CrmLeadsPage';
import CrmLeadFormPage from './pages/CrmLeadFormPage';
import CrmContactsPage from './pages/CrmContactsPage';
import CrmContactFormPage from './pages/CrmContactFormPage';
import CrmAccountsPage from './pages/CrmAccountsPage';
import CrmAccountFormPage from './pages/CrmAccountFormPage';
import CrmCustomersPage from './pages/CrmCustomersPage';
import CrmOpportunitiesPage from './pages/CrmOpportunitiesPage';
import CrmDealFormPage from './pages/CrmDealFormPage';
import CrmRecordDetailPage from './pages/CrmRecordDetailPage';
import CrmDocumentsPage from './pages/CrmDocumentsPage';
import CrmEnquiriesPage from './pages/CrmEnquiriesPage';
import CrmCampaignsPage from './pages/CrmCampaignsPage';
import CrmCampaignFormPage from './pages/CrmCampaignFormPage';
import CrmTasksPage from './pages/CrmTasksPage';
import CrmTaskFormPage from './pages/CrmTaskFormPage';
import CrmMeetingsPage from './pages/CrmMeetingsPage';
import CrmCallsPage from './pages/CrmCallsPage';

/**
 * Self-contained CRM Module shell rendered inside the existing ERP AppShell.
 * Navigation lives inside the grouped CRM sidebar dropdown (no top scrolling bar).
 */
export default function CRMModule() {
  const { data: bootstrap } = useQuery({
    queryKey: ['crm-bootstrap'],
    queryFn: async () => (await api.get('/crm/bootstrap')).data,
    staleTime: 60 * 1000,
  });

  return (
    <div className="w-full max-w-full px-1 sm:px-1.5 lg:px-2 pb-4 min-h-full">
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
        <Route path="documents" element={<CrmDocumentsPage bootstrap={bootstrap} />} />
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
    </div>
  );
}
