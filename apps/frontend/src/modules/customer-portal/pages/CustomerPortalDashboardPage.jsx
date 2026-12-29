import CustomerPortalDashboard from '../components/CustomerPortalDashboard';
import { useCustomerPortal } from '../context/customerPortalContext';

/**
 * Customer Store Dashboard Page (/customer-portal/store and /customer-portal/dashboard).
 * Uses 100% live customer-scoped data provided by CustomerPortalProvider.
 */
export default function CustomerPortalDashboardPage() {
  const {
    myOrders,
    products,
    categories,
    cartTotals,
    customerNotifications,
    isDark,
    navigateToView,
    handleSelectOrder,
    handleSelectCategory
  } = useCustomerPortal();

  return (
    <CustomerPortalDashboard
      myOrders={myOrders}
      products={products}
      categories={categories}
      cartTotals={cartTotals}
      notifications={customerNotifications}
      isDark={isDark}
      onNavigateView={navigateToView}
      onSelectOrder={handleSelectOrder}
      onSelectCategory={handleSelectCategory}
    />
  );
}
