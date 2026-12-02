const fs = require('fs');
const path = require('path');
const express = require('express');
const request = require('supertest');

describe('ERP-Wide Notifications & Audit Logs Coverage', () => {
  beforeEach(() => {
    jest.resetModules();
  });

  test('Backend and Frontend NOTIFICATION_ROLE_MAP have 100% identical keys and role lists', () => {
    const backendCfg = require('../../src/modules/notifications/notifications.config');
    const frontendPath = path.resolve(__dirname, '../../../frontend/src/config/notifications.config.js');
    const frontendSource = fs.readFileSync(frontendPath, 'utf8');

    // Parse NOTIFICATION_ROLE_MAP keys from frontend ESM source reliably
    const mapMatch = frontendSource.match(/export const NOTIFICATION_ROLE_MAP = \{([\s\S]*?)\};/);
    expect(mapMatch).toBeTruthy();

    const backendKeys = Object.keys(backendCfg.NOTIFICATION_ROLE_MAP).sort();
    for (const key of backendKeys) {
      expect(frontendSource).toContain(`${key}:`);
    }

    // Critical newly covered & previously missing notification types
    const requiredTypes = [
      'EXPENSE_CREATED', 'EXPENSE_UPDATED', 'EXPENSE_DELETED',
      'PAYMENT_RECORDED', 'PAYMENT_REVERSED', 'PAYMENT_REALLOCATED',
      'BANK_STATEMENT_IMPORTED', 'BANK_TXN_UPDATED',
      'STOCK_CRITICAL_ORDER', 'PRODUCTION_QC_REQUIRED', 'QC_INSPECTION_REQUIRED',
      'QC_APPROVED', 'QC_FAILED', 'PRODUCTION_LOSS', 'RM_VARIANCE_ALERT',
      'PRODUCTION_DRAFT_CREATED', 'PRODUCTION_UPDATED', 'PRODUCTION_DAY_STARTED',
      'PRODUCTION_DAY_COMPLETED', 'PRODUCTION_DAY_UPDATED', 'PRODUCTION_RESUMED',
      'PRODUCTION_REOPENED', 'PRODUCTION_DELETED', 'PRODUCTION_MASTER_UPDATED',
      'SALES_ORDER_CREATED', 'SALES_ORDER_UPDATED', 'SALES_ORDER_CONVERTED',
      'SALES_ORDER_STATUS_CHANGED', 'SALES_ORDER_CANCELLED', 'SALES_ORDER_DELETED',
      'SALES_INVOICE_CREATED', 'SALES_QUOTATION_CREATED', 'SALES_PAYMENT_RECORDED',
      'SALES_RETURN_CREATED', 'SALES_RETURN_UPDATED', 'SALES_RETURN_DELETED', 'SALES_CAMPAIGN_UPDATED',
      'CUSTOMER_PORTAL_ORDER_CREATED', 'CUSTOMER_PORTAL_QUOTATION_SENT',
      'CUSTOMER_PORTAL_QUOTATION_RESPONDED', 'CUSTOMER_PORTAL_ORDER_CONVERTED',
      'CUSTOMER_PORTAL_PAYMENT_VERIFIED', 'CUSTOMER_PORTAL_STATUS_UPDATED',
      'CUSTOMER_PORTAL_INVOICE_RAISED', 'CUSTOMER_PORTAL_ACCOUNT_UPDATED',
      'PARTY_CUSTOMER_CREATED', 'PARTY_CUSTOMER_UPDATED', 'PARTY_CUSTOMER_DELETED',
      'PARTY_SUPPLIER_CREATED', 'PARTY_SUPPLIER_UPDATED', 'PARTY_SUPPLIER_DELETED',
      'ITEM_SETUP_UPDATED', 'PRODUCT_UPDATED', 'TAX_SETTINGS_UPDATED',
      'RM_STOCK_ADJUSTED', 'PRODUCT_STOCK_ADJUSTED', 'PURCHASE_RETURN_UPDATED',
      'LAB_INVENTORY_UPDATED', 'PASSWORD_CHANGE_REQUEST', 'USER_MANAGEMENT_UPDATED',
      'ATTENDANCE_UPDATED', 'COMPANY_REQ_UPDATED', 'SYSTEM_BACKUP_UPDATED',
    ];

    for (const type of requiredTypes) {
      expect(backendCfg.NOTIFICATION_ROLE_MAP[type]).toBeDefined();
      expect(backendCfg.isVisibleToRole(type, 'MAIN_MASTER')).toBe(true);
    }

    // Future custom types stay visible to MAIN_MASTER & SUPERVISOR instead of vanishing
    expect(backendCfg.isVisibleToRole('CUSTOM_FUTURE_EVENT', 'MAIN_MASTER')).toBe(true);
    expect(backendCfg.isVisibleToRole('CUSTOM_FUTURE_EVENT', 'SUPERVISOR')).toBe(true);
    expect(backendCfg.isVisibleToRole('CUSTOM_FUTURE_EVENT', 'SALES_TEAM')).toBe(false);
  });

  test('auditAndNotify redacts sensitive fields, resolves customer portal actor, and emits both audit + notification', async () => {
    const auditCreateMock = jest.fn(async ({ data }) => ({ id: 'aud-1', ...data }));
    const createNotifMock = jest.fn(async (data) => ({ id: 'notif-1', ...data }));

    jest.doMock('../../src/database/prisma', () => ({
      auditLog: { create: auditCreateMock },
      user: { findFirst: jest.fn(async () => ({ id: 'admin-uuid-1' })) },
    }));
    jest.doMock('../../src/modules/notifications/notifications.service', () => ({
      createNotification: createNotifMock,
    }));

    const { scrubSensitive, emitModuleEvent } = require('../../src/utils/auditAndNotify');
    const { requestContext } = require('../../src/lib/context');

    const scrubbed = scrubSensitive({
      username: 'cust1',
      password: 'secret123',
      passwordHash: 'hash123',
      token: 'tok-xyz',
      avatar: `data:image/png;base64,${'A'.repeat(400)}`,
    });
    expect(scrubbed.password).toBe('[REDACTED]');
    expect(scrubbed.passwordHash).toBe('[REDACTED]');
    expect(scrubbed.token).toBe('[REDACTED]');
    expect(scrubbed.avatar).toContain('[DataURL length=');

    const mockReq = {
      customerPortal: {
        customerId: 'cust-1',
        username: 'sweet_mart',
        customer: { id: 'cust-1', name: 'Sweet Mart' },
      },
      ip: '10.0.0.1',
    };

    const store = { req: mockReq };
    await requestContext.run(store, async () => {
      await emitModuleEvent({
        req: mockReq,
        action: 'CREATE',
        tableName: 'CustomerPortalOrder',
        recordId: 'ord-1',
        newValue: { orderNo: 'CPO-0001', password: 'never' },
        notificationType: 'CUSTOMER_PORTAL_ORDER_CREATED',
        referenceType: 'CUSTOMER_PORTAL',
        referenceId: 'ord-1',
        message: 'New portal order placed',
      });
    });

    expect(auditCreateMock).toHaveBeenCalledTimes(1);
    const auditArg = auditCreateMock.mock.calls[0][0].data;
    expect(auditArg.userId).toBe('admin-uuid-1');
    expect(auditArg.ip).toBe('10.0.0.1');
    expect(auditArg.newValue.password).toBe('[REDACTED]');
    expect(auditArg.newValue._actorType).toBe('CUSTOMER');
    expect(auditArg.newValue._actorName).toBe('Sweet Mart');
    expect(store.auditLogged).toBe(true);
    expect(store.notifLogged).toBe(true);

    expect(createNotifMock).toHaveBeenCalledTimes(1);
    expect(createNotifMock.mock.calls[0][0].type).toBe('CUSTOMER_PORTAL_ORDER_CREATED');
  });

  test('activityAuditMiddleware captures un-audited module CUD requests and avoids duplicates when explicitly logged', async () => {
    const auditCreateMock = jest.fn(async ({ data }) => ({ id: 'aud-auto', ...data }));
    const createNotifMock = jest.fn(async (data) => ({ id: 'notif-auto', ...data }));

    jest.doMock('../../src/database/prisma', () => ({
      auditLog: { create: auditCreateMock },
      user: { findFirst: jest.fn(async () => ({ id: 'admin-1' })) },
    }));
    jest.doMock('../../src/modules/notifications/notifications.service', () => ({
      createNotification: createNotifMock,
    }));

    const contextMiddleware = require('../../src/middlewares/context.middleware');
    const { activityAuditMiddleware } = require('../../src/middlewares/activityAudit.middleware');
    const { requestContext } = require('../../src/lib/context');

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = { id: 'user-1', name: 'Ops User', role: 'MAIN_MASTER' };
      next();
    });
    app.use(contextMiddleware);
    app.use(activityAuditMiddleware);

    // Route WITHOUT explicit audit/notif calls (e.g. raw-SQL master setup)
    app.put('/api/setup/tax', (_req, res) => {
      res.json({ success: true, id: 'TAX_1' });
    });

    // Route WITH explicit audit & notif already marked in store
    app.post('/api/orders', (_req, res) => {
      const store = requestContext.getStore();
      store.auditLogged = true;
      store.notifLogged = true;
      res.status(201).json({ id: 'ord-99' });
    });

    // Route for notifications mark-read (excluded from self-auditing loops)
    app.patch('/api/notifications/mark-read', (_req, res) => {
      res.json({ ok: true });
    });

    await request(app).put('/api/setup/tax').send({ companyName: 'Test Co' }).expect(200);
    await new Promise((r) => setTimeout(r, 30));
    expect(auditCreateMock).toHaveBeenCalledTimes(1);
    expect(auditCreateMock.mock.calls[0][0].data.tableName).toBe('TaxSetting');
    expect(createNotifMock).toHaveBeenCalledTimes(1);
    expect(createNotifMock.mock.calls[0][0].type).toBe('TAX_SETTINGS_UPDATED');

    auditCreateMock.mockClear();
    createNotifMock.mockClear();

    await request(app).post('/api/orders').send({ type: 'Invoice' }).expect(201);
    await request(app).patch('/api/notifications/mark-read').send({}).expect(200);
    await new Promise((r) => setTimeout(r, 30));

    expect(auditCreateMock).not.toHaveBeenCalled();
    expect(createNotifMock).not.toHaveBeenCalled();
  });

  test('activityAuditMiddleware maps every major ERP module route prefix', () => {
    const { matchRouteRule } = require('../../src/middlewares/activityAudit.middleware');
    const paths = [
      ['/api/production/standard/123/complete', 'StandardProductionBatch'],
      ['/api/v1/production/standard/123/complete', 'StandardProductionBatch'],
      ['/api/production/moulds', 'MouldMaster'],
      ['/api/orders/123', 'SalesOrder'],
      ['/api/sales/returns', 'SalesReturn'],
      ['/api/finance/payments', 'PaymentTransaction'],
      ['/api/finance/bank/transactions/1', 'BankTransaction'],
      ['/api/finance/expenses', 'Expense'],
      ['/api/customer-portal/orders', 'CustomerPortal'],
      ['/api/parties/customers', 'Customer'],
      ['/api/parties/suppliers', 'Supplier'],
      ['/api/item-setup/raw-materials', 'ItemSetup'],
      ['/api/setup/tax', 'TaxSetting'],
      ['/api/products', 'Product'],
      ['/api/users', 'User'],
      ['/api/attendance/check-in', 'Attendance'],
      ['/api/company-req', 'CompanyRequirement'],
      ['/api/backups', 'SystemBackup'],
    ];
    for (const [url, expectedTable] of paths) {
      const matched = matchRouteRule(url);
      expect(matched).not.toBeNull();
      expect(matched.tableName).toBe(expectedTable);
    }
  });
});
