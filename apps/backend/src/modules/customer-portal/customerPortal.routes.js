const express = require('express');
const controller = require('./customerPortal.controller');
const customerPortalAuth = require('../../middlewares/customerPortalAuth.middleware');
const authMiddleware = require('../../middlewares/auth.middleware');
const roleMiddleware = require('../../middlewares/role.middleware');
const { loginIpLimiter, loginAccountLimiter } = require('../../middlewares/loginRateLimit.middleware');

const router = express.Router();

const erpAdminRoles = ['MAIN_MASTER', 'SUPERVISOR', 'SALES_TEAM', 'DELIVERY_STAFF', 'PURCHASE_ACCOUNTANT', 'PRODUCTION_STAFF'];

// ── Public Cashfree Webhook (strictly verified via HMAC-SHA256 raw body signature) ──
router.post('/payments/cashfree/webhook', controller.handleCashfreeWebhook);

// ── Customer-Side Portal Auth & Storefront Routes ──────────────────────────
router.post('/auth/login', loginIpLimiter, loginAccountLimiter, controller.portalLogin);
router.get('/auth/me', customerPortalAuth, controller.getPortalProfile);
router.get('/stream', customerPortalAuth, controller.connectPortalStream);
router.get('/payment-config', customerPortalAuth, controller.getPaymentConfig);
router.get('/payments', customerPortalAuth, controller.listMyPortalPayments);

router.get('/catalog', customerPortalAuth, controller.getPortalCatalog);
router.post('/catalog/:productId/rating', customerPortalAuth, controller.ratePortalProduct);

router.get('/wishlist', customerPortalAuth, controller.getMyWishlist);
router.post('/wishlist/:productId/toggle', customerPortalAuth, controller.toggleWishlistItem);
router.delete('/wishlist/:productId', customerPortalAuth, controller.removeWishlistItem);

router.post('/checkout/online/initiate', customerPortalAuth, controller.initiateOnlineCheckout);
router.post('/checkout/online/verify', customerPortalAuth, controller.verifyOnlineCheckout);
router.post('/orders', customerPortalAuth, controller.createPortalOrder);
router.get('/orders', customerPortalAuth, controller.listMyPortalOrders);
router.post('/orders/:id/respond-quotation', customerPortalAuth, controller.respondToQuotation);
router.post('/orders/:id/payment/initiate', customerPortalAuth, controller.initiatePortalPayment);
router.post('/orders/:id/payment/verify', customerPortalAuth, controller.verifyPortalPayment);
router.get('/orders/:id/payment-invoice/pdf', customerPortalAuth, controller.downloadMyPaymentInvoicePdf);
router.get('/orders/:id/invoice-data', customerPortalAuth, controller.getMyTaxInvoiceData);

// ── ERP Admin Management Routes (Separate Sidebar Module) ──────────────────
router.get('/admin/accounts', authMiddleware, roleMiddleware(erpAdminRoles), controller.listPortalAccountsAdmin);
router.post('/admin/accounts', authMiddleware, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'SALES_TEAM']), controller.createOrUpdatePortalAccountAdmin);
router.patch('/admin/accounts/:id/toggle', authMiddleware, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'SALES_TEAM']), controller.togglePortalAccountAdmin);

router.get('/admin/pending-alerts', authMiddleware, roleMiddleware(erpAdminRoles), controller.getPendingPortalOrderAlertsAdmin);
router.get('/admin/orders', authMiddleware, roleMiddleware(erpAdminRoles), controller.listPortalOrdersAdmin);
router.get('/admin/orders/:id', authMiddleware, roleMiddleware(erpAdminRoles), controller.getPortalOrderAdmin);
router.get('/admin/orders/:id/payments', authMiddleware, roleMiddleware(erpAdminRoles), controller.getPortalOrderPaymentsAdmin);
router.get('/admin/orders/:id/payment-invoice/pdf', authMiddleware, roleMiddleware(erpAdminRoles), controller.downloadPaymentInvoicePdfAdmin);
router.post('/admin/orders/:id/sync-from-sales-order', authMiddleware, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'SALES_TEAM', 'PURCHASE_ACCOUNTANT']), controller.syncFromSalesOrderAdmin);
router.post('/admin/orders/:id/send-quotation', authMiddleware, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'SALES_TEAM']), controller.sendQuotationAdmin);
router.post('/admin/orders/:id/convert-to-sales-order', authMiddleware, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'SALES_TEAM']), controller.convertToSalesOrderAdmin);
router.patch('/admin/orders/:id/manual-payment', authMiddleware, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'SALES_TEAM', 'PURCHASE_ACCOUNTANT']), controller.updateManualPaymentAdmin);
router.patch('/admin/orders/:id/status', authMiddleware, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'SALES_TEAM', 'DELIVERY_STAFF', 'PRODUCTION_STAFF']), controller.updatePortalOrderStatusAdmin);
router.post('/admin/orders/:id/raise-invoice', authMiddleware, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'SALES_TEAM', 'PURCHASE_ACCOUNTANT']), controller.raiseInvoiceAdmin);

module.exports = router;
