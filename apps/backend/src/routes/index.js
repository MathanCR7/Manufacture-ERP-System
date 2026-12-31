const express = require('express');
const router = express.Router();
const authMiddleware = require('../middlewares/auth.middleware');
const authRoutes = require('../modules/auth/auth.routes');
const userRoutes = require('../modules/user/user.routes');
const dashboardRoutes = require('../modules/dashboard/dashboard.routes');
const rmRoutes = require('../modules/rawmaterial/rawmaterial.routes');
const partiesRoutes = require('../modules/parties/parties.routes');
const itemSetupRoutes = require('../modules/item-setup/item-setup.routes');
const auditRoutes = require('../modules/audit/audit.routes');
const notificationsRoutes = require('../modules/notifications/notifications.routes');

// System
router.use('/', require('./dashboard_api.routes'));
router.use('/auth', authRoutes);
router.use('/users', userRoutes);
router.use('/layouts', authMiddleware, require('../modules/layouts/layouts.routes'));

const SYSTEM_ROLES = [
  { id: 'MAIN_MASTER', name: 'MAIN_MASTER', label: 'Main Master / Admin', description: 'Full system administrative access' },
  { id: 'SUPERVISOR', name: 'SUPERVISOR', label: 'Supervisor', description: 'Production & floor supervision' },
  { id: 'PRODUCTION_STAFF', name: 'PRODUCTION_STAFF', label: 'Production Staff', description: 'Production floor operations' },
  { id: 'PURCHASE_ACCOUNTANT', name: 'PURCHASE_ACCOUNTANT', label: 'Purchase Accountant', description: 'Procurement and accounting' },
  { id: 'MATERIALS_RECEIVER', name: 'MATERIALS_RECEIVER', label: 'Materials Receiver', description: 'Store & GRN gate receiving' },
  { id: 'SALES_TEAM', name: 'SALES_TEAM', label: 'Sales Team / Staff', description: 'Sales orders, billing and CRM' },
  { id: 'DELIVERY_STAFF', name: 'DELIVERY_STAFF', label: 'Delivery Staff', description: 'Dispatch and logistics' },
  { id: 'LAB_ASSISTANT', name: 'LAB_ASSISTANT', label: 'Lab Assistant', description: 'Quality control and lab tests' }
];

router.get('/roles', (req, res) => {
  res.json(SYSTEM_ROLES);
});
router.use('/dashboard', authMiddleware, dashboardRoutes);
router.use('/parties', authMiddleware, partiesRoutes);
router.use('/item-setup', authMiddleware, itemSetupRoutes);
router.use('/product-subcategories', authMiddleware, require('../modules/product-subcategory/product-subcategory.routes'));
router.use('/product-spec-templates', authMiddleware, require('../modules/product-spec-template/product-spec-template.routes'));
router.use('/setup/tax', require('../modules/setup/tax.routes'));
router.use('/audit-logs', authMiddleware, auditRoutes);
router.use('/logs', authMiddleware, require('../modules/logs/logs.routes'));
router.use('/notifications', notificationsRoutes);
router.use('/backups', require('../modules/backup/backup.routes'));
router.use('/', rmRoutes);

router.use('/po', require('../modules/purchase/po.routes'));
router.get('/purchase/live-rate', authMiddleware, (req, res, next) => require('../modules/production/liveRate.controller').getLiveRate(req, res, next));
router.use('/rm-quotations', require('../modules/purchase/rm-quotation.routes'));
router.use('/grn', require('../modules/grn/grn.routes'));

// ERP modules
router.use('/purchase-return', authMiddleware, require('../modules/purchase-return/purchase-return.routes'));
router.use('/inventory', authMiddleware, require('../modules/inventory/inventory.routes'));
router.use('/lab-inventory', authMiddleware, require('../modules/lab-inventory/lab-inventory.routes'));
router.use('/rm-lab-category', authMiddleware, require('../modules/rm-lab-category/rm-lab-category.routes'));
router.use('/rm-stock-adjustment', authMiddleware, require('../modules/rm-stock-adjustment/rm-stock-adjustment.routes'));
router.use('/product-stock-adjustment', authMiddleware, require('../modules/product-stock-adjustment/product-stock-adjustment.routes'));
router.use('/products/stock-adjustment', authMiddleware, require('../modules/product-stock-adjustment/product-stock-adjustment.routes'));

// New modules
router.use('/attendance', require('../modules/attendance/attendance.routes'));
router.use('/hrm', require('../modules/hrm/hrm.routes'));
router.use('/search', require('../modules/search/search.routes'));
router.use('/qr-lifecycle', require('../modules/qr-lifecycle/qr-lifecycle.routes'));

// Public Order Invoice PDF Routes (Directly accessible via WhatsApp links without login)
const ordersRoutes = require('../modules/production/orders.routes');
router.get('/public/orders/:id/pdf', ordersRoutes.getOrderPdfHandler);
router.get('/public/orders/pdf', ordersRoutes.getOrderPdfHandler);

// Production & Orders Modules
router.use('/products', authMiddleware, require('../modules/production/products.routes'));
router.use('/production', authMiddleware, require('../modules/production/production.routes'));
router.use('/orders', authMiddleware, require('../modules/production/orders.routes'));
router.use('/forecasting', authMiddleware, require('../modules/forecasting/forecasting.routes'));

// Sales Module
router.use('/sales', authMiddleware, require('../modules/sales/sales.routes'));

// CRM Module (Additive — isolated under /crm)
router.use('/crm', authMiddleware, require('../modules/crm/crm.routes'));

// Customer Portal Module (Isolated Customer Auth + ERP Admin Management)
router.use('/customer-portal', require('../modules/customer-portal/customerPortal.routes'));

// Asset Management Module
router.use('/asset-management', authMiddleware, require('../modules/asset-management/asset-management.routes'));

// Finance Module
router.use('/finance', authMiddleware, require('../modules/finance/finance.routes'));

// TallyPrime-Style GST Rate-Wise Ledger Report (Additive Route)
router.use('/reports/gst-ledger', authMiddleware, require('../modules/finance/gstLedger.routes'));

// Reports & Analytics Module
router.use('/reports', authMiddleware, require('../modules/reports/reports.routes'));

// Company Requirement Form & Directory Module
router.use('/company-req', authMiddleware, require('../modules/company-req/company-req.routes'));

router.get('/health', (req, res) => res.status(200).json({ status: 'OK' }));

module.exports = router;
