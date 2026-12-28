import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ToastProvider } from './context/ToastContext';
import { ThemeProvider } from './context/ThemeContext';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { CompaniesPage } from './pages/CompaniesPage';
import { UsersPage } from './pages/UsersPage';
import { RolesPage } from './pages/RolesPage';
import { ErpsPage } from './pages/ErpsPage';
import { BillingPage } from './pages/BillingPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { AuditLogsPage } from './pages/AuditLogsPage';
import { DiscountsPage } from './pages/DiscountsPage';
import { PaymentAdvicePage } from './pages/PaymentAdvicePage';
import { PricingCalculatorPage } from './pages/PricingCalculatorPage';
import { ComplianceHubPage } from './pages/ComplianceHubPage';
import { CustomerPortalPage } from './pages/CustomerPortalPage';

function ProtectedRoutes() {
  const { admin, loading } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        Checking session…
      </div>
    );
  }

  if (!admin) {
    return <LoginPage />;
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/companies" element={<CompaniesPage />} />
        <Route path="/users" element={<UsersPage />} />
        <Route path="/roles" element={<RolesPage />} />
        <Route path="/erps" element={<ErpsPage />} />
        <Route path="/discounts" element={<DiscountsPage />} />
        <Route path="/billing" element={<BillingPage />} />
        <Route path="/payment-advice" element={<PaymentAdvicePage />} />
        <Route path="/payments" element={<PaymentsPage />} />
        <Route path="/compliance" element={<ComplianceHubPage />} />
        <Route path="/pricing" element={<PricingCalculatorPage />} />
        <Route path="/audit-logs" element={<AuditLogsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/plans" element={<PricingCalculatorPage isPublic />} />
              <Route path="/portal" element={<CustomerPortalPage />} />
              <Route path="*" element={<ProtectedRoutes />} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </ThemeProvider>
  );
}
