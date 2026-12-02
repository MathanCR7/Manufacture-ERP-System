const { requestContext } = require('../lib/context');
const { recordAudit, emitActivityNotification, resolveActor } = require('../utils/auditAndNotify');

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

const EXCLUDED_PATH_PREFIXES = [
  '/api/auth',
  '/api/notifications',
  '/api/audit-logs',
  '/api/customer-portal/login',
  '/api/customer-portal/verify',
  '/api/search',
  '/api/dashboard',
];

const ROUTE_RULES = [
  { prefix: '/api/production/standard', tableName: 'StandardProductionBatch', moduleLabel: 'Standard Production', notifByMethod: { POST: 'PRODUCTION_UPDATED', PUT: 'PRODUCTION_UPDATED', PATCH: 'PRODUCTION_UPDATED', DELETE: 'PRODUCTION_DELETED' } },
  { prefix: '/api/production/moulds', tableName: 'MouldMaster', moduleLabel: 'Production Mould', notifByMethod: { POST: 'PRODUCTION_MASTER_UPDATED', PUT: 'PRODUCTION_MASTER_UPDATED', PATCH: 'PRODUCTION_MASTER_UPDATED', DELETE: 'PRODUCTION_MASTER_UPDATED' } },
  { prefix: '/api/production/bases', tableName: 'BaseMaster', moduleLabel: 'Base Master', notifByMethod: { POST: 'PRODUCTION_MASTER_UPDATED', PUT: 'PRODUCTION_MASTER_UPDATED', PATCH: 'PRODUCTION_MASTER_UPDATED', DELETE: 'PRODUCTION_MASTER_UPDATED' } },
  { prefix: '/api/production/templates', tableName: 'ProductionTemplate', moduleLabel: 'Production Template', notifByMethod: { POST: 'PRODUCTION_MASTER_UPDATED', PUT: 'PRODUCTION_MASTER_UPDATED', PATCH: 'PRODUCTION_MASTER_UPDATED', DELETE: 'PRODUCTION_MASTER_UPDATED' } },
  { prefix: '/api/production/base-templates', tableName: 'BaseProductionTemplate', moduleLabel: 'Base Production Template', notifByMethod: { POST: 'PRODUCTION_MASTER_UPDATED', PUT: 'PRODUCTION_MASTER_UPDATED', PATCH: 'PRODUCTION_MASTER_UPDATED', DELETE: 'PRODUCTION_MASTER_UPDATED' } },
  { prefix: '/api/production', tableName: 'ProductionBatch', moduleLabel: 'Production', notifByMethod: { POST: 'PRODUCTION_UPDATED', PUT: 'PRODUCTION_UPDATED', PATCH: 'PRODUCTION_UPDATED', DELETE: 'PRODUCTION_DELETED' } },
  { prefix: '/api/orders', tableName: 'SalesOrder', moduleLabel: 'Sales Order', notifByMethod: { POST: 'SALES_ORDER_CREATED', PUT: 'SALES_ORDER_UPDATED', PATCH: 'SALES_ORDER_STATUS_CHANGED', DELETE: 'SALES_ORDER_DELETED' } },
  { prefix: '/api/sales/returns', tableName: 'SalesReturn', moduleLabel: 'Sales Return', notifByMethod: { POST: 'SALES_RETURN_CREATED', PUT: 'SALES_RETURN_UPDATED', PATCH: 'SALES_RETURN_UPDATED', DELETE: 'SALES_RETURN_DELETED' } },
  { prefix: '/api/sales', tableName: 'SalesOrder', moduleLabel: 'Sales & Billing', notifByMethod: { POST: 'SALES_ORDER_CREATED', PUT: 'SALES_ORDER_UPDATED', PATCH: 'SALES_ORDER_STATUS_CHANGED', DELETE: 'SALES_ORDER_DELETED' } },
  { prefix: '/api/finance/payments', tableName: 'PaymentTransaction', moduleLabel: 'Payments', notifByMethod: { POST: 'PAYMENT_RECORDED', PUT: 'PAYMENT_REALLOCATED', PATCH: 'PAYMENT_REALLOCATED', DELETE: 'PAYMENT_REVERSED' } },
  { prefix: '/api/finance/bank', tableName: 'BankTransaction', moduleLabel: 'Bank Reconciliation', notifByMethod: { POST: 'BANK_STATEMENT_IMPORTED', PUT: 'BANK_TXN_UPDATED', PATCH: 'BANK_TXN_UPDATED', DELETE: 'BANK_TXN_UPDATED' } },
  { prefix: '/api/finance', tableName: 'Expense', moduleLabel: 'Finance & Expenses', notifByMethod: { POST: 'EXPENSE_CREATED', PUT: 'EXPENSE_UPDATED', PATCH: 'EXPENSE_UPDATED', DELETE: 'EXPENSE_DELETED' } },
  { prefix: '/api/customer-portal', tableName: 'CustomerPortal', moduleLabel: 'Customer Portal', notifByMethod: { POST: 'CUSTOMER_PORTAL_STATUS_UPDATED', PUT: 'CUSTOMER_PORTAL_STATUS_UPDATED', PATCH: 'CUSTOMER_PORTAL_STATUS_UPDATED', DELETE: 'CUSTOMER_PORTAL_STATUS_UPDATED' } },
  { prefix: '/api/parties/customers', tableName: 'Customer', moduleLabel: 'Customer Party', notifByMethod: { POST: 'PARTY_CUSTOMER_CREATED', PUT: 'PARTY_CUSTOMER_UPDATED', PATCH: 'PARTY_CUSTOMER_UPDATED', DELETE: 'PARTY_CUSTOMER_DELETED' } },
  { prefix: '/api/parties/suppliers', tableName: 'Supplier', moduleLabel: 'Supplier Party', notifByMethod: { POST: 'PARTY_SUPPLIER_CREATED', PUT: 'PARTY_SUPPLIER_UPDATED', PATCH: 'PARTY_SUPPLIER_UPDATED', DELETE: 'PARTY_SUPPLIER_DELETED' } },
  { prefix: '/api/parties', tableName: 'Party', moduleLabel: 'Parties', notifByMethod: { POST: 'PARTY_CUSTOMER_CREATED', PUT: 'PARTY_CUSTOMER_UPDATED', PATCH: 'PARTY_CUSTOMER_UPDATED', DELETE: 'PARTY_CUSTOMER_DELETED' } },
  { prefix: '/api/item-setup', tableName: 'ItemSetup', moduleLabel: 'Item Setup', notifByMethod: { POST: 'ITEM_SETUP_UPDATED', PUT: 'ITEM_SETUP_UPDATED', PATCH: 'ITEM_SETUP_UPDATED', DELETE: 'ITEM_SETUP_UPDATED' } },
  { prefix: '/api/product-subcategories', tableName: 'ProductSubCategory', moduleLabel: 'Product Subcategory', notifByMethod: { POST: 'ITEM_SETUP_UPDATED', PUT: 'ITEM_SETUP_UPDATED', PATCH: 'ITEM_SETUP_UPDATED', DELETE: 'ITEM_SETUP_UPDATED' } },
  { prefix: '/api/product-spec-templates', tableName: 'ProductSpecTemplate', moduleLabel: 'Product Spec Template', notifByMethod: { POST: 'ITEM_SETUP_UPDATED', PUT: 'ITEM_SETUP_UPDATED', PATCH: 'ITEM_SETUP_UPDATED', DELETE: 'ITEM_SETUP_UPDATED' } },
  { prefix: '/api/setup/tax', tableName: 'TaxSetting', moduleLabel: 'Tax Settings', notifByMethod: { POST: 'TAX_SETTINGS_UPDATED', PUT: 'TAX_SETTINGS_UPDATED', PATCH: 'TAX_SETTINGS_UPDATED', DELETE: 'TAX_SETTINGS_UPDATED' } },
  { prefix: '/api/products', tableName: 'Product', moduleLabel: 'Finished Product', notifByMethod: { POST: 'PRODUCT_UPDATED', PUT: 'PRODUCT_UPDATED', PATCH: 'PRODUCT_UPDATED', DELETE: 'PRODUCT_UPDATED' } },
  { prefix: '/api/rm-stock-adjustment', tableName: 'RMStockAdjustment', moduleLabel: 'RM Stock Adjustment', notifByMethod: { POST: 'RM_STOCK_ADJUSTED', PUT: 'RM_STOCK_ADJUSTED', PATCH: 'RM_STOCK_ADJUSTED', DELETE: 'RM_STOCK_ADJUSTED' } },
  { prefix: '/api/product-stock-adjustment', tableName: 'ProductStockAdjustment', moduleLabel: 'Product Stock Adjustment', notifByMethod: { POST: 'PRODUCT_STOCK_ADJUSTED', PUT: 'PRODUCT_STOCK_ADJUSTED', PATCH: 'PRODUCT_STOCK_ADJUSTED', DELETE: 'PRODUCT_STOCK_ADJUSTED' } },
  { prefix: '/api/purchase-return', tableName: 'PurchaseReturn', moduleLabel: 'Purchase Return', notifByMethod: { POST: 'PURCHASE_RETURN_UPDATED', PUT: 'PURCHASE_RETURN_UPDATED', PATCH: 'PURCHASE_RETURN_UPDATED', DELETE: 'PURCHASE_RETURN_UPDATED' } },
  { prefix: '/api/lab-inventory', tableName: 'LabInventory', moduleLabel: 'Lab Inventory', notifByMethod: { POST: 'LAB_INVENTORY_UPDATED', PUT: 'LAB_INVENTORY_UPDATED', PATCH: 'LAB_INVENTORY_UPDATED', DELETE: 'LAB_INVENTORY_UPDATED' } },
  { prefix: '/api/rm-lab-category', tableName: 'RMLabCategory', moduleLabel: 'RM Lab Category', notifByMethod: { POST: 'LAB_INVENTORY_UPDATED', PUT: 'LAB_INVENTORY_UPDATED', PATCH: 'LAB_INVENTORY_UPDATED', DELETE: 'LAB_INVENTORY_UPDATED' } },
  { prefix: '/api/users', tableName: 'User', moduleLabel: 'User Management', notifByMethod: { POST: 'USER_MANAGEMENT_UPDATED', PUT: 'USER_MANAGEMENT_UPDATED', PATCH: 'USER_MANAGEMENT_UPDATED', DELETE: 'USER_MANAGEMENT_UPDATED' } },
  { prefix: '/api/attendance', tableName: 'Attendance', moduleLabel: 'Attendance', notifByMethod: { POST: 'ATTENDANCE_UPDATED', PUT: 'ATTENDANCE_UPDATED', PATCH: 'ATTENDANCE_UPDATED', DELETE: 'ATTENDANCE_UPDATED' } },
  { prefix: '/api/company-req', tableName: 'CompanyRequirement', moduleLabel: 'Company Requirements', notifByMethod: { POST: 'COMPANY_REQ_UPDATED', PUT: 'COMPANY_REQ_UPDATED', PATCH: 'COMPANY_REQ_UPDATED', DELETE: 'COMPANY_REQ_UPDATED' } },
  { prefix: '/api/backups', tableName: 'SystemBackup', moduleLabel: 'System Backup', notifByMethod: { POST: 'SYSTEM_BACKUP_UPDATED', PUT: 'SYSTEM_BACKUP_UPDATED', PATCH: 'SYSTEM_BACKUP_UPDATED', DELETE: 'SYSTEM_BACKUP_UPDATED' } },
  { prefix: '/api/po', tableName: 'PurchaseOrder', moduleLabel: 'Purchase Order', notifByMethod: { POST: 'PO_CREATED', PUT: 'PO_UPDATED', PATCH: 'PO_STATUS_CHANGED', DELETE: 'PO_CANCELLED' } },
  { prefix: '/api/rm-quotations', tableName: 'RMQuotation', moduleLabel: 'RM Quotation', notifByMethod: { POST: 'QUOTATION_RECEIVED', PUT: 'QUOTATION_RECEIVED', PATCH: 'QUOTATION_RECEIVED', DELETE: 'QUOTATION_RECEIVED' } },
  { prefix: '/api/grn', tableName: 'GRN', moduleLabel: 'GRN', notifByMethod: { POST: 'GRN_SUBMITTED', PUT: 'GRN_SUBMITTED', PATCH: 'GRN_SUBMITTED', DELETE: 'GRN_SUBMITTED' } },
  { prefix: '/api/inventory', tableName: 'RawMaterial', moduleLabel: 'Raw Material Inventory', notifByMethod: { POST: 'ITEM_SETUP_UPDATED', PUT: 'ITEM_SETUP_UPDATED', PATCH: 'ITEM_SETUP_UPDATED', DELETE: 'ITEM_SETUP_UPDATED' } },
  { prefix: '/api/asset-management', tableName: 'Asset', moduleLabel: 'Asset Management', notifByMethod: { POST: 'ASSET_PO_CREATED', PUT: 'ASSET_PO_CREATED', PATCH: 'ASSET_PO_CREATED', DELETE: 'ASSET_DECOMMISSIONED' } },
];

function normalizeApiPath(originalUrl = '') {
  return originalUrl.split('?')[0].replace(/^\/api\/v1(?=\/|$)/, '/api');
}

function matchRouteRule(originalUrl = '') {
  const cleanUrl = normalizeApiPath(originalUrl);
  return ROUTE_RULES.find((r) => cleanUrl.startsWith(r.prefix)) || null;
}

function methodToAction(method) {
  if (method === 'POST') return 'CREATE';
  if (method === 'DELETE') return 'DELETE';
  return 'UPDATE';
}

function extractRecordId(req, responseBody) {
  const fromBody = responseBody && typeof responseBody === 'object'
    ? (responseBody.id
        || responseBody.batchId
        || responseBody.orderId
        || responseBody.data?.id
        || responseBody.batch?.id
        || responseBody.order?.id
        || responseBody.expense?.id
        || responseBody.payment?.id
        || responseBody.customer?.id
        || responseBody.supplier?.id
        || responseBody.product?.id
        || responseBody.record?.id)
    : null;
  if (fromBody) return String(fromBody);

  const paramId = req.params?.id || req.params?.batchId || req.params?.orderId || req.params?.customerId || req.params?.dayId;
  if (paramId) return String(paramId);

  // Last UUID or identifier segment in URL
  const segments = (req.originalUrl || '').split('?')[0].split('/').filter(Boolean);
  const candidate = [...segments].reverse().find((seg) => /^[0-9a-f-]{8,}$/i.test(seg) || /^[A-Z]+-[0-9]+/.test(seg));
  return candidate || 'N/A';
}

function extractReadableName(req, responseBody) {
  const b = responseBody?.data || responseBody || {};
  const body = req.body || {};
  return (
    b.batchNumber || b.orderNumber || b.invoiceNumber || b.quotationNumber || b.poNumber
    || b.name || b.title || b.companyName || b.materialName || b.code
    || body.batchNumber || body.orderNumber || body.name || body.title || body.companyName || body.materialName || body.code
    || null
  );
}

/**
 * Safety-net middleware: guarantees that any successful CUD request
 * (POST/PUT/PATCH/DELETE returning < 400) that did not already record an
 * AuditLog or emit a Notification automatically records them.
 */
function activityAuditMiddleware(req, res, next) {
  if (!MUTATION_METHODS.has(req.method)) return next();

  const cleanUrl = normalizeApiPath(req.originalUrl || req.url || '');
  if (EXCLUDED_PATH_PREFIXES.some((prefix) => cleanUrl.startsWith(prefix))) {
    return next();
  }

  let capturedBody = null;
  const origJson = res.json.bind(res);
  res.json = (payload) => {
    capturedBody = payload;
    return origJson(payload);
  };

  res.on('finish', () => {
    if (res.statusCode < 200 || res.statusCode >= 400) return;

    const store = requestContext.getStore();
    const rule = matchRouteRule(cleanUrl);
    if (!rule) return;

    const action = methodToAction(req.method);
    const recordId = extractRecordId(req, capturedBody);
    const readableName = extractReadableName(req, capturedBody);

    setImmediate(async () => {
      try {
        if (!store?.auditLogged) {
          await recordAudit({
            req,
            action,
            tableName: rule.tableName,
            recordId,
            newValue: {
              endpoint: cleanUrl,
              method: req.method,
              ...(req.body && typeof req.body === 'object' ? req.body : {}),
            },
            markContext: false,
          });
        }

        if (!store?.notifLogged) {
          const notifType = rule.notifByMethod[req.method];
          if (notifType) {
            const actor = await resolveActor(req);
            const verb = action === 'CREATE' ? 'created' : action === 'DELETE' ? 'deleted' : 'updated';
            const targetLabel = readableName ? `${rule.moduleLabel} "${readableName}"` : `${rule.moduleLabel}${recordId !== 'N/A' ? ` (${recordId})` : ''}`;
            await emitActivityNotification({
              type: notifType,
              req,
              referenceType: rule.tableName,
              referenceId: recordId,
              message: `${targetLabel} ${verb} by ${actor.actorName}.`,
              metadata: {
                endpoint: cleanUrl,
                method: req.method,
                action,
                tableName: rule.tableName,
              },
              markContext: false,
            });
          }
        }
      } catch (err) {
        console.error('[activityAuditMiddleware] async logging error:', err.message);
      }
    });
  });

  next();
}

module.exports = {
  activityAuditMiddleware,
  matchRouteRule,
  extractRecordId,
};
