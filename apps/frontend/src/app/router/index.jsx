import React, { Component, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import ProtectedRoute from '@/components/guards/ProtectedRoute';
import RoleGuard from '@/components/guards/RoleGuard';
import AppShell from '@/components/layout/AppShell';
import { RotateCw, AlertCircle } from 'lucide-react';
import useAuthStore, { getRedirectPathByRole } from '@/app/store/authStore';

const LoginPage = lazy(() => import('@/modules/auth/pages/LoginPage'));
const UserRolePage = lazy(() => import('@/modules/admin/pages/UserRolePage'));
const UserManagementPage = lazy(() => import('@/modules/admin/pages/UserManagementPage'));

const POListPage = lazy(() => import('@/modules/purchase/pages/POListPage'));
const CreatePOPage = lazy(() => import('@/modules/purchase/pages/CreatePOPage'));
const EditPOPage = lazy(() => import('@/modules/purchase/pages/EditPOPage'));
const PODetailPage = lazy(() => import('@/modules/purchase/pages/PODetailPage'));
const RMQuotationPage = lazy(() => import('@/modules/purchase/pages/RMQuotationPage'));
const SupplierQuotationPublicPage = lazy(() => import('@/modules/purchase/pages/SupplierQuotationPublicPage'));
const AssetQuotationPublicPage = lazy(() => import('@/modules/asset-management/pages/AssetQuotationPublicPage'));
const RMStockPage = lazy(() => import('@/modules/purchase/pages/RMStockPage'));
const RMINOUTStockPage = lazy(() => import('@/modules/purchase/pages/RMINOUTStockPage'));
const RMExpiryStockPage = lazy(() => import('@/modules/purchase/pages/RMExpiryStockPage'));
const RMLowStockPage = lazy(() => import('@/modules/purchase/pages/RMLowStockPage'));
const PurchaseReturnAddPage = lazy(() => import('@/modules/purchase/pages/PurchaseReturnAddPage'));
const PurchaseReturnListPage = lazy(() => import('@/modules/purchase/pages/PurchaseReturnListPage'));
const StockAdjustmentAddPage = lazy(() => import('@/modules/purchase/pages/StockAdjustmentAddPage'));
const StockAdjustmentListPage = lazy(() => import('@/modules/purchase/pages/StockAdjustmentListPage'));

const DashboardPage = lazy(() => import('@/modules/dashboard/pages/DashboardPage'));
const ExecutiveDashboardPage    = lazy(() => import('@/modules/dashboard/pages/ExecutiveDashboardPage'));
const SalesDashboardPage        = lazy(() => import('@/modules/dashboard/pages/SalesDashboardPage'));
const ProductionDashboardPage   = lazy(() => import('@/modules/dashboard/pages/ProductionDashboardPage'));
const InventoryDashboardPage    = lazy(() => import('@/modules/dashboard/pages/InventoryDashboardPage'));
const FinanceDashboardPage      = lazy(() => import('@/modules/dashboard/pages/FinanceDashboardPage'));
const HRDashboardPage           = lazy(() => import('@/modules/dashboard/pages/HRDashboardPage'));
const MaintenanceDashboardPage  = lazy(() => import('@/modules/dashboard/pages/MaintenanceDashboardPage'));
const LabDashboardPage          = lazy(() => import('@/modules/dashboard/pages/LabDashboardPage'));

// Parties Module
const CustomerListPage = lazy(() => import('@/modules/parties/pages/CustomerListPage'));
const AddCustomerPage = lazy(() => import('@/modules/parties/pages/AddCustomerPage'));
const SupplierListPage = lazy(() => import('@/modules/parties/pages/SupplierListPage'));
const AddSupplierPage = lazy(() => import('@/modules/parties/pages/AddSupplierPage'));

// Company Requirement Form & Directory Module
const CompanyReqListPage = lazy(() => import('@/modules/company-req/pages/CompanyReqListPage'));
const CompanyReqFormPage = lazy(() => import('@/modules/company-req/pages/CompanyReqFormPage'));

// Item Setup Module
const RMCategoryListPage = lazy(() => import('@/modules/item-setup/pages/RMCategoryListPage'));
const RawMaterialListPage = lazy(() => import('@/modules/item-setup/pages/RawMaterialListPage'));
const NonInventoryItemListPage = lazy(() => import('@/modules/item-setup/pages/NonInventoryItemListPage'));
const ProductCategoryListPage = lazy(() => import('@/modules/item-setup/pages/ProductCategoryListPage'));
const ProductListPage = lazy(() => import('@/modules/item-setup/pages/ProductListPage'));
const TaxSettingsPage = lazy(() => import('@/modules/item-setup/pages/TaxSettingsPage'));
const ExpenseMasterListPage = lazy(() => import('@/modules/item-setup/pages/ExpenseMasterListPage'));
const MouldMasterListPage = lazy(() => import('@/modules/item-setup/pages/MouldMasterListPage'));
const BulkStorageUnitMasterListPage = lazy(() => import('@/modules/item-setup/pages/BulkStorageUnitMasterListPage'));

const AuditLogListPage = lazy(() => import('@/modules/admin/pages/AuditLogListPage'));
const SystemLogsPage = lazy(() => import('@/modules/admin/pages/SystemLogsPage'));
const NotificationAuditPanel = lazy(() => import('@/modules/admin/pages/NotificationAuditPanel'));
const BackupListPage = lazy(() => import('@/modules/admin/pages/BackupListPage'));
const NotificationsListPage = lazy(() => import('@/modules/admin/pages/NotificationsListPage'));

const RMWasteListPage = lazy(() => import('@/modules/waste/pages/RMWasteListPage'));
const CreateRMWastePage = lazy(() => import('@/modules/waste/pages/CreateRMWastePage'));

// GRN Module
const UpcomingDeliveriesPage = lazy(() => import('@/modules/grn/pages/UpcomingDeliveriesPage'));
const ReceiveDeliveryPage = lazy(() => import('@/modules/grn/pages/ReceiveDeliveryPage'));
const GRNViewPage = lazy(() => import('@/modules/grn/pages/GRNViewPage'));
const GRNListPage = lazy(() => import('@/modules/grn/pages/GRNListPage'));

// Lab Module
const PendingLabTestsPage = lazy(() => import('@/modules/lab/pages/PendingLabTestsPage'));
const LabTestPage = lazy(() => import('@/modules/lab/pages/LabTestPage'));
const LabResultsPage = lazy(() => import('@/modules/lab/pages/LabResultsPage'));
const LabInventoryListPage = lazy(() => import('@/modules/lab/pages/LabInventoryListPage'));
const LabInventoryAddPage = lazy(() => import('@/modules/lab/pages/LabInventoryAddPage'));
const LabInventoryUsagePage = lazy(() => import('@/modules/lab/pages/LabInventoryUsagePage'));

// NEW: RM Lab Category & Required Results
const RMLabCategoryPage = lazy(() => import('@/modules/lab/pages/RMLabCategoryPage'));

// Shared
const ChangeProfilePage = lazy(() => import('@/modules/shared/pages/ChangeProfilePage'));
const ChangePasswordPage = lazy(() => import('@/modules/shared/pages/ChangePasswordPage'));
const CheckInOutPage = lazy(() => import('@/modules/shared/pages/CheckInOutPage'));
const QRLifecyclePage = lazy(() => import('@/modules/shared/pages/QRLifecyclePage'));

// Inventory Module
const InventoryUploadPage = lazy(() => import('@/modules/inventory/pages/InventoryUploadPage'));
const InventoryHealthCheckPage = lazy(() => import('@/modules/inventory/pages/InventoryHealthCheckPage'));

// Production Module Pages
const ProductStockPage = lazy(() => import('@/modules/production/pages/ProductStockPage'));
const LowStockAlertsPage = lazy(() => import('@/modules/production/pages/LowStockAlertsPage'));
const ProductStockAdjustmentListPage = lazy(() => import('@/modules/production/pages/ProductStockAdjustmentListPage'));
const ProductStockAdjustmentAddPage = lazy(() => import('@/modules/production/pages/ProductStockAdjustmentAddPage'));
const ProductionsPage = lazy(() => import('@/modules/production/pages/ProductionsPage'));
const ProductionRequirementPage = lazy(() => import('@/modules/production/pages/ProductionRequirementPage'));
const AddProductionPage = lazy(() => import('@/modules/production/pages/AddProductionPage'));

// Production Redesign (Base Master, Templates, Standard, Order-Based, Stock-Update)
const BaseMasterPage = lazy(() => import('@/modules/production/pages/BaseMasterPage'));
const ProductionTemplateListPage = lazy(() => import('@/modules/production/pages/ProductionTemplateListPage'));
const ProductionTemplateFormPage = lazy(() => import('@/modules/production/pages/ProductionTemplateFormPage'));
const StandardProductionListPage = lazy(() => import('@/modules/production/pages/StandardProductionListPage'));
const StandardProductionFormPage = lazy(() => import('@/modules/production/pages/StandardProductionFormPage'));
const OrderBasedProductionListPage = lazy(() => import('@/modules/production/pages/OrderBasedProductionListPage'));
const OrderBasedProductionFormPage = lazy(() => import('@/modules/production/pages/OrderBasedProductionFormPage'));
const StockUpdateProductionListPage = lazy(() => import('@/modules/production/pages/StockUpdateProductionListPage'));
const StockUpdateProductionFormPage = lazy(() => import('@/modules/production/pages/StockUpdateProductionFormPage'));

// Sales Module Pages
const SalesBillingPage = lazy(() => import('@/modules/sales/pages/SalesBillingPage'));
const SalesOrderSAPPage = lazy(() => import('@/modules/sales/pages/SalesOrderSAPPage'));
const SalesListPage = lazy(() => import('@/modules/sales/pages/SalesListPage'));
const SalesReturnsPage = lazy(() => import('@/modules/sales/pages/SalesReturnsPage'));
const SalesDashboard = lazy(() => import('@/modules/sales/pages/SalesDashboard'));
const QCQueuePage = lazy(() => import('@/modules/production/pages/QCQueuePage'));

// Customer Order Module Pages
const AddOrderPage = lazy(() => import('@/modules/production/pages/AddOrderPage'));

// Customer Portal Module (Public Customer Store Panel + Admin Order Manager)
const CustomerPortalLoginPage = lazy(() => import('@/modules/customer-portal/pages/CustomerPortalLoginPage'));
const CustomerPortalLayout = lazy(() => import('@/modules/customer-portal/layouts/CustomerPortalLayout'));
const CustomerPortalDashboardPage = lazy(() => import('@/modules/customer-portal/pages/CustomerPortalDashboardPage'));
const CustomerPortalCatalogPage = lazy(() => import('@/modules/customer-portal/pages/CustomerPortalCatalogPage'));
const CustomerPortalWishlistPage = lazy(() => import('@/modules/customer-portal/pages/CustomerPortalWishlistPage'));
const CustomerPortalCartPage = lazy(() => import('@/modules/customer-portal/pages/CustomerPortalCartPage'));
const CustomerPortalOrdersPage = lazy(() => import('@/modules/customer-portal/pages/CustomerPortalOrdersPage'));
const CustomerPortalPaymentsPage = lazy(() => import('@/modules/customer-portal/pages/CustomerPortalPaymentsPage'));
const CustomerPortalAddressesPage = lazy(() => import('@/modules/customer-portal/pages/CustomerPortalAddressesPage'));
const CustomerPortalProfilePage = lazy(() => import('@/modules/customer-portal/pages/CustomerPortalProfilePage'));
const CustomerPortalHelpPage = lazy(() => import('@/modules/customer-portal/pages/CustomerPortalHelpPage'));
const CustomerPortalAdminPage = lazy(() => import('@/modules/customer-portal/pages/CustomerPortalAdminPage'));

// CRM Module (Lead -> Enquiry -> Costing -> Quote -> Order -> Dispatch -> Service)
const CRMModule = lazy(() => import('@/modules/crm/CRMModule'));

// HRM Module (My Space, Onboarding, Leave Tracker, Attendance, Time Logs, Engagement, Operations, Reports)
const HRMModule = lazy(() => import('@/modules/hrm/HRMModule'));

// Operations Calendar Module Pages
const OperationsCalendarPage = lazy(() => import('@/modules/calendar/pages/OperationsCalendarPage'));

// Asset Management Module
const AssetManagementPage = lazy(() => import('@/modules/asset-management/pages/AssetManagementPage'));

// Finance Module
const ExpensesPage = lazy(() => import('@/modules/finance/pages/ExpensesPage'));
const FinanceModuleDashboardPage = lazy(() => import('@/modules/finance/pages/FinanceDashboardPage'));
const FinanceDocumentsPage = lazy(() => import('@/modules/finance/pages/FinanceDocumentsPage'));
const PartyLedgerAgingPage = lazy(() => import('@/modules/finance/pages/PartyLedgerAgingPage'));
const BankStatementPage = lazy(() => import('@/modules/finance/pages/BankStatementPage'));
const BankMasterPage = lazy(() => import('@/modules/finance/pages/BankMasterPage'));
const GstFilingPage = lazy(() => import('@/modules/finance/pages/GstFilingPage'));
const GstRateLedgerPage = lazy(() => import('@/modules/finance/pages/GstRateLedgerPage'));

// Reports & Analytics Module Pages
const OverallReportPage = lazy(() => import('@/pages/reports/OverallReportPage'));
const RawMaterialsReportsPage = lazy(() => import('@/pages/reports/RawMaterialsReportsPage'));
const ProductionReportsPage = lazy(() => import('@/pages/reports/production-reports'));
const ProductStockReportPage = lazy(() => import('@/pages/reports/ProductStockReportPage'));
const SalesReportsPage = lazy(() => import('@/pages/reports/sales_reports'));
const MouldBulkReportPage = lazy(() => import('@/pages/reports/MouldBulkReportPage'));
const PurchaseVendorReportPage = lazy(() => import('@/pages/reports/PurchaseVendorReportPage'));
const LabReportsPage = lazy(() => import('@/pages/reports/lab-reports'));
const WastageLossReportPage = lazy(() => import('@/pages/reports/WastageLossReportPage'));
const StockAgingReportPage = lazy(() => import('@/pages/reports/StockAgingReportPage'));
const OperatorProductivityReportPage = lazy(() => import('@/pages/reports/OperatorProductivityReportPage'));
const ProfitabilityReportPage = lazy(() => import('@/pages/reports/ProfitabilityReportPage'));

// Preserve query parameters (e.g. ?search=...&reportBatchId=...&cockpitBatchId=...) when redirecting legacy production paths
const RedirectWithSearch = ({ to }) => {
  const { search } = useLocation();
  return <Navigate to={{ pathname: to, search }} replace />;
};

// Placeholder for missing modules
const PlaceholderPage = ({ title }) => (
  <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700">
    <div className="text-center">
      <h2 className="text-xl font-medium text-slate-600 dark:text-slate-400">{title} Page</h2>
      <p className="mt-2 text-sm text-slate-500">Coming soon in the next phase.</p>
    </div>
  </div>
);

// Dashboard Route Wrapper for role-based redirects
const DashboardRouteWrapper = ({ children }) => {
  const { user } = useAuthStore();
  
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  
  if (user.role === 'MAIN_MASTER' || user.role === 'SUPERVISOR') {
    return children;
  }
  
  return <Navigate to={getRedirectPathByRole(user.role)} replace />;
};

class RouteErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, isChunkError: false };
  }

  static getDerivedStateFromError(error) {
    const isChunkError = 
      error?.message?.includes('dynamically imported module') ||
      error?.message?.includes('Loading chunk') ||
      error?.message?.includes('Failed to fetch') ||
      error?.name === 'ChunkLoadError';
    return { hasError: true, error, isChunkError };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[RouteErrorBoundary] Caught error:', error, errorInfo);
    const isChunk = 
      error?.message?.includes('dynamically imported module') ||
      error?.message?.includes('Loading chunk') ||
      error?.message?.includes('Failed to fetch') ||
      error?.name === 'ChunkLoadError';

    if (isChunk) {
      const lastReload = sessionStorage.getItem('chunk_reload_time');
      const now = Date.now();
      if (!lastReload || now - Number(lastReload) > 8000) {
        sessionStorage.setItem('chunk_reload_time', String(now));
        const url = new URL(window.location.href);
        url.searchParams.set('_v', String(now));
        window.location.replace(url.toString());
      }
    }
  }

  handleReload = () => {
    sessionStorage.removeItem('chunk_reload_time');
    const url = new URL(window.location.href);
    url.searchParams.set('_v', Date.now().toString());
    window.location.replace(url.toString());
  };

  handleReset = () => {
    this.setState({ hasError: false, error: null, isChunkError: false });
  };

  render() {
    if (this.state.hasError) {
      if (this.state.isChunkError) {
        return (
          <div className="flex h-[80vh] flex-col items-center justify-center p-6 text-center">
            <div className="w-14 h-14 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 rounded-2xl flex items-center justify-center mb-4 shadow-sm border border-indigo-100 dark:border-indigo-900/50">
              <RotateCw className="w-6 h-6 animate-spin-hover" />
            </div>
            <h2 className="text-xl font-bold text-slate-900 dark:text-white">Page Update Available</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md">
              A newer version of this module is available. Click below to load the latest version.
            </p>
            <button
              onClick={this.handleReload}
              className="mt-5 px-5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" /> Reload Page
            </button>
          </div>
        );
      }

      return (
        <div className="flex h-[80vh] flex-col items-center justify-center p-6 text-center">
          <div className="w-14 h-14 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 rounded-2xl flex items-center justify-center mb-4 shadow-sm border border-rose-100 dark:border-rose-900/50">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 dark:text-white">Something Went Wrong</h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md">
            {this.state.error?.message || 'An unexpected error occurred while loading this view.'}
          </p>
          <div className="mt-5 flex items-center gap-3">
            <button
              onClick={this.handleReset}
              className="px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl shadow transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
            >
              <RotateCw className="w-3.5 h-3.5" /> Try Again
            </button>
            <button
              onClick={() => {
                this.handleReset();
                window.location.href = '/dashboard';
              }}
              className="px-4 py-2.5 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold rounded-xl transition-all cursor-pointer"
            >
              Dashboard
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

const AppRouter = () => {
  return (
    <RouteErrorBoundary>
      <Suspense fallback={
      <div className="flex h-[80vh] items-center justify-center bg-[#F4F3FF] dark:bg-slate-950 rounded-2xl">
        <div className="text-center space-y-4">
          <RotateCw className="w-10 h-10 text-indigo-600 animate-spin mx-auto" />
          <p className="text-slate-600 dark:text-slate-400 font-medium">Synchronizing ERP modules...</p>
        </div>
      </div>
    }>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/quote/:quotationId/:token" element={<SupplierQuotationPublicPage />} />
        <Route path="/asset-quote/:pqId/:token" element={<AssetQuotationPublicPage />} />
        <Route path="/customer-portal/login" element={<CustomerPortalLoginPage />} />
        <Route path="/customer-portal" element={<CustomerPortalLayout />}>
          <Route index element={<Navigate to="/customer-portal/store" replace />} />
          <Route path="store" element={<CustomerPortalDashboardPage />} />
          <Route path="dashboard" element={<CustomerPortalDashboardPage />} />
          <Route path="add-order" element={<CustomerPortalCatalogPage />} />
          <Route path="products" element={<Navigate to="/customer-portal/add-order" replace />} />
          <Route path="wishlist" element={<CustomerPortalWishlistPage />} />
          <Route path="cart" element={<CustomerPortalCartPage />} />
          <Route path="orders" element={<CustomerPortalOrdersPage key="orders" mode="orders" />} />
          <Route path="quotations" element={<Navigate to="/customer-portal/orders" replace />} />
          <Route path="track" element={<CustomerPortalOrdersPage key="track" mode="track" />} />
          <Route path="payments" element={<CustomerPortalPaymentsPage />} />
          <Route path="invoices" element={<CustomerPortalOrdersPage key="invoices" mode="invoices" />} />
          <Route path="addresses" element={<CustomerPortalAddressesPage />} />
          <Route path="profile" element={<CustomerPortalProfilePage />} />
          <Route path="help" element={<CustomerPortalHelpPage />} />
          <Route path="*" element={<Navigate to="/customer-portal/store" replace />} />
        </Route>
        
        {/* Protected Routes */}
        <Route element={<ProtectedRoute />}>
          <Route element={<AppShell />}>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            
            {/* Shared Routes */}
            <Route path="/profile" element={<ChangeProfilePage />} />
            <Route path="/change-password" element={<ChangePasswordPage />} />
            <Route path="/attendance" element={<Navigate to="/hrm/attendance" replace />} />
            <Route path="/qr-lifecycle/:id" element={<QRLifecyclePage />} />

            {/* Dashboard Routes */}
            <Route path="/dashboard" element={
              <DashboardRouteWrapper>
                <DashboardPage />
              </DashboardRouteWrapper>
            } />
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR']} />}>
              <Route path="/dashboard/executive"   element={<ExecutiveDashboardPage />} />
              <Route path="/dashboard/hr"          element={<HRDashboardPage />} />
              <Route path="/dashboard/maintenance" element={<MaintenanceDashboardPage />} />
            </Route>
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM']} />}>
              <Route path="/dashboard/sales"     element={<SalesDashboardPage />} />
              <Route path="/dashboard/finance"   element={<FinanceDashboardPage />} />
            </Route>
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']} />}>
              <Route path="/dashboard/production" element={<ProductionDashboardPage />} />
            </Route>
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT']} />}>
              <Route path="/dashboard/inventory" element={<InventoryDashboardPage />} />
            </Route>
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT']} />}>
              <Route path="/dashboard/lab" element={<LabDashboardPage />} />
            </Route>
            
            {/* Parties Module */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT']} />}>
              <Route path="/parties/customers" element={<CustomerListPage />} />
              <Route path="/parties/customers/add" element={<CustomerListPage />} />
              <Route path="/parties/customers/edit/:id" element={<CustomerListPage />} />
              <Route path="/parties/suppliers" element={<SupplierListPage />} />
              <Route path="/parties/suppliers/add" element={<SupplierListPage />} />
              <Route path="/parties/suppliers/edit/:id" element={<SupplierListPage />} />
            </Route>

            {/* Company Requirement Form & Directory Module */}
            <Route path="/company-directory" element={<CompanyReqListPage />} />
            <Route path="/company-directory/req-form" element={<CompanyReqFormPage />} />
            <Route path="/company-directory/edit/:id" element={<CompanyReqFormPage />} />

            {/* Item Setup Module */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT']} />}>
              <Route path="/setup/rm-category" element={<RMCategoryListPage />} />
            </Route>
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT']} />}>
              <Route path="/setup/raw-material" element={<RawMaterialListPage />} />
              <Route path="/setup/non-inventory" element={<NonInventoryItemListPage />} />
              <Route path="/setup/product-category" element={<ProductCategoryListPage />} />
              <Route path="/setup/product" element={<ProductListPage />} />
              <Route path="/setup/tax" element={<TaxSettingsPage />} />
              <Route path="/setup/expense-master" element={<ExpenseMasterListPage />} />
              <Route path="/setup/mould-master" element={<MouldMasterListPage />} />
              <Route path="/setup/bulk-storage-unit" element={<BulkStorageUnitMasterListPage />} />
            </Route>
            
            {/* Purchase Orders (View) */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'MATERIALS_RECEIVER']} />}>
              <Route path="/purchase-orders" element={<POListPage />} />
              <Route path="/purchase-orders/:id" element={<PODetailPage />} />
              <Route path="/purchase-quotations" element={<RMQuotationPage />} />
            </Route>
            
            {/* Create PO — must come BEFORE /purchase-orders/:id to avoid conflict */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'PURCHASE_ACCOUNTANT']} />}>
              <Route path="/purchase-orders/create" element={<CreatePOPage />} />
              <Route path="/purchase-orders/edit/:id" element={<EditPOPage />} />
            </Route>

            {/* Purchase Return */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT', 'PRODUCTION_STAFF']} />}>
              <Route path="/purchase-return/add" element={<PurchaseReturnListPage />} />
              <Route path="/purchase-return/list" element={<PurchaseReturnListPage />} />
            </Route>
            
            {/* GRN Module */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT']} />}>
              <Route path="/grn/upcoming" element={<UpcomingDeliveriesPage />} />
              <Route path="/grn/view/:grnId" element={<GRNViewPage />} />
              <Route path="/grn/list" element={<GRNListPage />} />
            </Route>

            {/* GRN Receive */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'MATERIALS_RECEIVER']} />}>
              <Route path="/grn/receive/:poId" element={<ReceiveDeliveryPage />} />
            </Route>

            {/* Inventory Management */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT', 'LAB_ASSISTANT', 'PRODUCTION_STAFF', 'SALES_TEAM']} />}>
              <Route path="/inventory/health-check" element={<InventoryHealthCheckPage />} />
              <Route path="/stock/health-check" element={<InventoryHealthCheckPage />} />
              <Route path="/inventory-health-check" element={<InventoryHealthCheckPage />} />
            </Route>

            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER']} />}>
              <Route path="/inventory/upload" element={<InventoryUploadPage />} />
              <Route path="/inventory/list" element={<Navigate to="/rm/stock" replace />} />
              <Route path="/inventory/batches" element={<Navigate to="/rm/stock" replace />} />
            </Route>

            {/* RM Stock */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT', 'LAB_ASSISTANT']} />}>
              <Route path="/rm/stock" element={<RMStockPage />} />
              <Route path="/rm/stock/in-out" element={<RMINOUTStockPage />} />
              <Route path="/rm/stock/expiry" element={<RMExpiryStockPage />} />
              <Route path="/rm/stock/low" element={<RMLowStockPage />} />
              <Route path="/rm/stock-adjustment/add" element={<StockAdjustmentListPage />} />
              <Route path="/rm/stock-adjustment/list" element={<StockAdjustmentListPage />} />
            </Route>

            {/* Lab Testing */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT']} />}>
              <Route path="/lab/pending" element={<PendingLabTestsPage />} />
              <Route path="/lab/results" element={<LabResultsPage />} />
            </Route>
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'LAB_ASSISTANT', 'SUPERVISOR']} />}>
              <Route path="/lab/test/:grnId" element={<LabTestPage />} />
            </Route>

            {/* NEW: RM Lab Category & Required Results */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'LAB_ASSISTANT']} />}>
              <Route path="/lab/rm-lab-category" element={<RMLabCategoryPage />} />
            </Route>

            {/* Lab Inventory */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT']} />}>
              <Route path="/lab-inventory/list" element={<LabInventoryListPage />} />
              <Route path="/lab-inventory/add" element={<LabInventoryListPage />} />
              <Route path="/lab-inventory/use" element={<LabInventoryUsagePage />} />
            </Route>

            {/* Unified Sales & Order Management */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM']} />}> 
              <Route path="/sales/billing" element={<SalesBillingPage />} />
              <Route path="/sales/pos" element={<Navigate to="/sales/order" replace />} />
              <Route path="/order" element={<SalesOrderSAPPage />} />
              <Route path="/sales/order" element={<SalesOrderSAPPage />} />
              <Route path="/sales/sap-order" element={<SalesOrderSAPPage />} />
              <Route path="/sales/add" element={<SalesBillingPage />} />
              <Route path="/sales/return" element={<SalesReturnsPage />} />
              <Route path="/sales/dashboard" element={<SalesDashboard />} />
            </Route>

            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'DELIVERY_STAFF']} />}>
              <Route path="/sales/orders" element={<SalesListPage />} />
              <Route path="/sales/list" element={<SalesListPage />} />
              <Route path="/customer-portal-admin" element={<CustomerPortalAdminPage defaultTab="orders" />} />
            </Route>

            {/* Customer Portal Admin Accounts */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM']} />}>
              <Route path="/customer-portal-admin/accounts" element={<CustomerPortalAdminPage defaultTab="accounts" />} />
            </Route>

            {/* CRM Module (Isolated Additive Module) */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'PRODUCTION_STAFF', 'LAB_ASSISTANT', 'DELIVERY_STAFF']} />}>
              <Route path="/crm/*" element={<CRMModule />} />
            </Route>

            {/* HRM Module (Synced with existing User Management) */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'SALES_TEAM', 'PRODUCTION_STAFF', 'LAB_ASSISTANT', 'MATERIALS_RECEIVER', 'DELIVERY_STAFF']} />}>
              <Route path="/hrm/*" element={<HRMModule />} />
            </Route>
            {/* Products */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT', 'MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT', 'PRODUCTION_STAFF', 'SALES_TEAM']} />}>
              <Route path="/products/stock" element={<ProductStockPage />} />
              <Route path="/products/stock/in-out" element={<ProductStockPage />} />
              <Route path="/products/low-stock" element={<LowStockAlertsPage />} />
              <Route path="/products/stock-adjustment" element={<ProductStockAdjustmentListPage />} />
              <Route path="/products/stock-adjustment/list" element={<ProductStockAdjustmentListPage />} />
              <Route path="/products/stock-adjustment/add" element={<ProductStockAdjustmentAddPage />} />
            </Route>

            {/* Production */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT', 'MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT', 'PRODUCTION_STAFF', 'SALES_TEAM']} />}>
              {/* Masters */}
              <Route path="/production/masters/base" element={<BaseMasterPage />} />

              {/* Templates */}
              <Route path="/production/templates" element={<ProductionTemplateListPage />} />
              <Route path="/production/templates/add" element={<ProductionTemplateFormPage />} />
              <Route path="/production/templates/:id/edit" element={<ProductionTemplateFormPage />} />

              {/* Batches Redesign - Standard Production Only */}
              <Route path="/production/standard" element={<StandardProductionListPage />} />
              <Route path="/production/standard/add" element={<StandardProductionFormPage />} />
              <Route path="/production/standard/edit/:id" element={<StandardProductionFormPage />} />
              <Route path="/production/standard/:id/edit" element={<StandardProductionFormPage />} />
              <Route path="/production/order-based/*" element={<RedirectWithSearch to="/production/standard" />} />
              <Route path="/production/order-based" element={<RedirectWithSearch to="/production/standard" />} />
              <Route path="/production/stock-update/*" element={<RedirectWithSearch to="/production/standard" />} />
              <Route path="/production/stock-update" element={<RedirectWithSearch to="/production/standard" />} />

              {/* Legacy / Direct Batch Redirects */}
              <Route path="/production/batches" element={<RedirectWithSearch to="/production/standard" />} />
              <Route path="/production/add" element={<Navigate to="/production/standard/add" replace />} />

              {/* Existing Sub-pages */}
              <Route path="/production/requirements" element={<ProductionRequirementPage />} />
              <Route path="/production/qc-queue" element={<QCQueuePage />} />

              {/* Redirect removed routes to standard production */}
              <Route path="/production/loss" element={<Navigate to="/production/standard" replace />} />
              <Route path="/production/loss-report" element={<Navigate to="/production/standard" replace />} />
            </Route>

            <Route path="/production/wastage" element={<Navigate to="/production/standard" replace />} />

            {/* Customer Orders */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT', 'MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT', 'PRODUCTION_STAFF', 'SALES_TEAM', 'DELIVERY_STAFF']} />}>
              <Route path="/orders" element={<Navigate to="/sales/list" replace />} />
              <Route path="/orders/add" element={<Navigate to="/sales/order" replace />} />
              <Route path="/orders/create" element={<Navigate to="/sales/order" replace />} />
              <Route path="/orders/list" element={<Navigate to="/sales/list" replace />} />
              <Route path="/orders/edit/:id" element={<Navigate to="/sales/list" replace />} />
              <Route path="/orders/status" element={<Navigate to="/sales/list" replace />} />
            </Route>

            {/* Operations Calendar */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT', 'MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT', 'PRODUCTION_STAFF', 'SALES_TEAM', 'DELIVERY_STAFF']} />}>
              <Route path="/calendar" element={<OperationsCalendarPage />} />
            </Route>

            {/* Finance & Accounts */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'MATERIALS_RECEIVER', 'PRODUCTION_STAFF', 'SALES_TEAM', 'LAB_ASSISTANT', 'ADMIN', 'OPERATOR']} />}>
              <Route path="/finance" element={<FinanceModuleDashboardPage />} />
              <Route path="/finance/dashboard" element={<FinanceModuleDashboardPage />} />
              <Route path="/finance/documents" element={<FinanceDocumentsPage />} />
              <Route path="/finance/ledger" element={<PartyLedgerAgingPage />} />
              <Route path="/finance/aging" element={<PartyLedgerAgingPage />} />
              <Route path="/finance/gst" element={<GstFilingPage />} />
              <Route path="/finance/gst-filing" element={<GstFilingPage />} />
              <Route path="/finance/cashbook" element={<BankStatementPage />} />
              <Route path="/finance/bank-statement" element={<BankStatementPage />} />
              <Route path="/finance/bank-master" element={<BankMasterPage />} />
              <Route path="/finance/expenses" element={<ExpensesPage />} />
              <Route path="/finance/accounts" element={<BankStatementPage />} />
            </Route>

            {/* TallyPrime-Style GST Rate-Wise Ledger (Restricted Roles) */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT', 'ACCOUNTANT', 'ADMIN']} />}>
              <Route path="/finance/gst-ledger" element={<GstRateLedgerPage />} />
              <Route path="/reports/gst-ledger" element={<GstRateLedgerPage />} />
            </Route>

            {/* Admin & Setup */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR']} />}>
              <Route path="/setup/items" element={<PlaceholderPage title="Item Setup" />} />
              <Route path="/audit-logs" element={<AuditLogListPage />} />
              <Route path="/admin/notifications-audit" element={<NotificationAuditPanel />} />
              <Route path="/admin/backups" element={<BackupListPage />} />
            </Route>

            {/* Master Admin Only: Folder-Wise System Log Report */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER']} />}>
              <Route path="/admin/system-logs" element={<SystemLogsPage />} />
            </Route>

            {/* Raw Material Waste */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER']} />}>
              <Route path="/waste/raw-material" element={<RMWasteListPage />} />
              <Route path="/waste/raw-material/add" element={<RMWasteListPage />} />
              <Route path="/waste/raw-material/edit/:id" element={<RMWasteListPage />} />
            </Route>
            
            {/* Notifications (All Roles) */}
            <Route path="/notifications" element={<NotificationsListPage />} />
            
            {/* Asset Management Module */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR']} />}>
              <Route path="/asset-management/requests" element={<AssetManagementPage defaultTab="requests" />} />
              <Route path="/asset-management/quotations" element={<AssetManagementPage defaultTab="quotations" />} />
              <Route path="/asset-management/orders" element={<AssetManagementPage defaultTab="orders" />} />
              <Route path="/asset-management/grpo" element={<AssetManagementPage defaultTab="grpo" />} />
              <Route path="/asset-management/invoice" element={<AssetManagementPage defaultTab="invoice" />} />
              <Route path="/asset-management/register" element={<AssetManagementPage defaultTab="register" />} />
              <Route path="/asset-management/reports" element={<AssetManagementPage defaultTab="reports" />} />
            </Route>

            {/* Reports & Analytics (Standard: Admin, Supervisor, Purchase Accountant) */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT']} />}>
              <Route path="/reports/overall" element={<OverallReportPage />} />
              <Route path="/reports/rawmaterialsreports" element={<RawMaterialsReportsPage />} />
              <Route path="/reports/production-reports" element={<ProductionReportsPage />} />
              <Route path="/reports/production-batches" element={<Navigate to="/reports/production-reports" replace />} />
              <Route path="/reports/product-stock" element={<ProductStockReportPage />} />
              <Route path="/reports/sales_reports" element={<SalesReportsPage />} />
              <Route path="/reports/sales-summary" element={<SalesReportsPage />} />
              <Route path="/reports/product-performance" element={<MouldBulkReportPage />} />
              <Route path="/reports/mould-bulk" element={<MouldBulkReportPage />} />
              <Route path="/reports/purchase-vendor" element={<PurchaseVendorReportPage />} />
              <Route path="/reports/lab-reports" element={<LabReportsPage />} />
              <Route path="/reports/qc-lab" element={<Navigate to="/reports/lab-reports" replace />} />
              <Route path="/reports/wastage-loss" element={<WastageLossReportPage />} />
              <Route path="/reports/stock-aging" element={<StockAgingReportPage />} />
            </Route>

            {/* Reports & Analytics (Operator Productivity: Admin & Supervisor) */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR']} />}>
              <Route path="/reports/operator-productivity" element={<OperatorProductivityReportPage />} />
            </Route>

            {/* Reports & Analytics (Profitability: Admin & Purchase Accountant) */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'PURCHASE_ACCOUNTANT']} />}>
              <Route path="/reports/profitability" element={<ProfitabilityReportPage />} />
            </Route>

            {/* Staff / User Management (Admin full edit, Supervisor view-only) */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER', 'SUPERVISOR']} />}>
              <Route path="/admin/users" element={<UserManagementPage />} />
            </Route>

            {/* Admin only */}
            <Route element={<RoleGuard allowedRoles={['MAIN_MASTER']} />}>
              <Route path="/admin/roles" element={<UserRolePage />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
    </RouteErrorBoundary>
  );
};

export default AppRouter;
