const express = require('express');
const request = require('supertest');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');

const mockPrisma = {
  $connect: jest.fn(),
  $disconnect: jest.fn(),
  $extends: jest.fn().mockReturnThis(),
  $executeRawUnsafe: jest.fn().mockResolvedValue(1),
  $queryRawUnsafe: jest.fn(),
  $transaction: jest.fn(async (cb) => cb(mockPrisma)),
  user: { findUnique: jest.fn().mockResolvedValue({ id: 'admin-1', isActive: true, ipAddress: null }) },
  companyDetails: { findFirst: jest.fn() },
  customer: { create: jest.fn(), findMany: jest.fn() },
  customerPortalAccount: {
    findUnique: jest.fn(),
    findFirst: jest.fn(),
    create: jest.fn(),
    update: jest.fn()
  },
  customerPortalOrder: {
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn()
  },
  customerPortalOrderItem: {
    deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
    createMany: jest.fn().mockResolvedValue({ count: 1 }),
    groupBy: jest.fn().mockResolvedValue([])
  },
  customerOrder: {
    create: jest.fn(),
    update: jest.fn().mockResolvedValue({}),
    updateMany: jest.fn().mockResolvedValue({ count: 1 })
  },
  customerOrderItem: {
    groupBy: jest.fn().mockResolvedValue([])
  },
  customerProductRating: {
    findMany: jest.fn().mockResolvedValue([]),
    upsert: jest.fn()
  },
  finishedProduct: {
    findMany: jest.fn()
  },
  productCategory: {
    findMany: jest.fn().mockResolvedValue([])
  },
  productSubcategory: {
    findMany: jest.fn().mockResolvedValue([])
  },
  documentSeries: {
    findFirst: jest.fn().mockResolvedValue(null)
  }
};

jest.mock('../../src/database/prisma', () => mockPrisma);
jest.mock('../../src/database/migrations/ensure_customer_portal_schema', () => ({
  ensureCustomerPortalSchema: jest.fn().mockResolvedValue({ applied: 0, errors: [] })
}));

const customerPortalRoutes = require('../../src/modules/customer-portal/customerPortal.routes');
const errorMiddleware = require('../../src/middlewares/error.middleware');

const app = express();
app.use(express.json());
app.use('/api/customer-portal', customerPortalRoutes);
app.use(errorMiddleware);

const makeScryptHash = (plain) => {
  const salt = '0123456789abcdef0123456789abcdef';
  const derived = crypto.scryptSync(plain, salt, 64).toString('hex');
  return `${salt}:${derived}`;
};

describe('Customer Portal API Tests (Auth, Catalog, Workflow & Cashfree Payment)', () => {
  const jwtSecret = process.env.JWT_SECRET || 'kulfi_super_secret_key_2026';
  let adminToken;
  let portalJwt;

  beforeAll(() => {
    process.env.JWT_SECRET = jwtSecret;
    adminToken = jwt.sign(
      { id: 'admin-1', role: 'MAIN_MASTER', name: 'Admin' },
      jwtSecret
    );
    portalJwt = jwt.sign(
      {
        scope: 'CUSTOMER_PORTAL',
        portalAccountId: 'pa-1',
        customerId: 'cust-1',
        username: 'royal_foods'
      },
      jwtSecret
    );
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.customerPortalAccount.findUnique.mockResolvedValue({
      id: 'pa-1',
      customerId: 'cust-1',
      username: 'royal_foods',
      passwordHash: makeScryptHash('pass1234'),
      portalToken: 'auto-tok-123',
      isActive: true,
      customer: {
        id: 'cust-1',
        name: 'Royal Foods',
        email: 'royal@example.com',
        phone: '9876543210',
        address: 'Chennai',
        gstin: '33AAACR1234F1Z5',
        customerType: 'WHOLESALE',
        status: 'ACTIVE'
      }
    });
  });

  it('authenticates customer with username/password and auto-generated login token link', async () => {
    mockPrisma.customerPortalAccount.update.mockResolvedValue({});

    const resPass = await request(app)
      .post('/api/customer-portal/auth/login')
      .send({ username: 'royal_foods', password: 'pass1234' });
    expect(resPass.statusCode).toBe(200);
    expect(resPass.body.token).toBeTruthy();
    expect(resPass.body.customer.name).toBe('Royal Foods');

    const resLink = await request(app)
      .post('/api/customer-portal/auth/login')
      .send({ token: 'auto-tok-123' });
    expect(resLink.statusCode).toBe(200);
    expect(resLink.body.account.username).toBe('royal_foods');
  });

  it('returns portal profile with mapped CompanyDetails fields', async () => {
    mockPrisma.companyDetails.findFirst.mockResolvedValue({
      companyName: 'VITTA INDUSTRIES',
      companyMobile: '9000011111',
      email: 'sales@vitta.in',
      companyAddress: 'Coimbatore',
      companyGstin: '33AAAAA0000A1Z5',
      logoUrl: '/uploads/logo.png'
    });

    const res = await request(app)
      .get('/api/customer-portal/auth/me')
      .set('Authorization', `Bearer ${portalJwt}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.company.companyName).toBe('VITTA INDUSTRIES');
    expect(res.body.company.phone).toBe('9000011111');
  });

  it('returns catalog end products using UOM.abbreviation and supports filters', async () => {
    mockPrisma.finishedProduct.findMany.mockResolvedValue([
      {
        id: 'prod-1',
        code: 'FP-000001',
        sku: 'KUL-01',
        name: 'Malai Kulfi Box',
        productName: 'Malai Kulfi Box',
        categoryId: 'cat-1',
        subcategoryId: 'sub-1',
        unitId: 'uom-1',
        salePrice: 120,
        cgst: 9,
        sgst: 9,
        igst: 0,
        currentStock: 50,
        category: { id: 'cat-1', name: 'Kulfi', code: 'KUL' },
        subcategory: { id: 'sub-1', name: 'Premium', code: 'PRM', categoryId: 'cat-1' },
        unit: { id: 'uom-1', name: 'Pieces', abbreviation: 'pcs' },
        createdAt: new Date()
      }
    ]);

    const res = await request(app)
      .get('/api/customer-portal/catalog?sortBy=price_asc')
      .set('Authorization', `Bearer ${portalJwt}`);

    expect(res.statusCode).toBe(200);
    expect(res.body.products).toHaveLength(1);
    expect(res.body.products[0].uomName).toBe('pcs');
    expect(res.body.products[0].gstRate).toBe(18);
  });

  it('blocks payment initiation before quotation acceptance and Sales Order creation', async () => {
    mockPrisma.customerPortalOrder.findFirst.mockResolvedValue({
      id: 'po-1',
      orderNumber: 'CP-000001',
      customerId: 'cust-1',
      status: 'QUOTATION_ACCEPTED',
      erpSalesOrderId: null,
      grandTotal: 1500,
      paidAmount: 0,
      paymentStatus: 'UNPAID',
      customer: { name: 'Royal Foods', phone: '9876543210' }
    });

    const res = await request(app)
      .post('/api/customer-portal/orders/po-1/payment/initiate')
      .set('Authorization', `Bearer ${portalJwt}`)
      .send({ preferredChannel: 'UPI' });

    expect(res.statusCode).toBe(400);
    expect(res.body.error).toMatch(/Sales Order/i);
  });

  it('allows Cashfree initiation & verification (marking status SUCCESS) once Sales Order is raised', async () => {
    mockPrisma.customerPortalOrder.findFirst.mockResolvedValue({
      id: 'po-2',
      orderNumber: 'CP-000002',
      customerId: 'cust-1',
      status: 'SALES_ORDER_RAISED',
      erpSalesOrderId: 'erp-so-2',
      erpInvoiceId: null,
      grandTotal: 2360,
      paidAmount: 0,
      paymentStatus: 'UNPAID',
      cashfreeOrderId: 'CF_CP-000002_123456',
      paymentMeta: {},
      customer: { name: 'Royal Foods', phone: '9876543210', email: 'royal@example.com' }
    });

    mockPrisma.customerPortalOrder.update.mockResolvedValue({
      id: 'po-2',
      orderNumber: 'CP-000002',
      status: 'SALES_ORDER_RAISED',
      paymentStatus: 'SUCCESS',
      paidAmount: 2360,
      paymentMethod: 'CASHFREE_QR',
      paymentChannel: 'QR',
      items: []
    });

    const initRes = await request(app)
      .post('/api/customer-portal/orders/po-2/payment/initiate')
      .set('Authorization', `Bearer ${portalJwt}`)
      .send({ preferredChannel: 'QR' });

    expect(initRes.statusCode).toBe(200);
    expect(initRes.body.payableAmount).toBe(2360);
    expect(initRes.body.supportedMethods).toContain('CREDIT_CARD');

    const verifyRes = await request(app)
      .post('/api/customer-portal/orders/po-2/payment/verify')
      .set('Authorization', `Bearer ${portalJwt}`)
      .send({ paymentChannel: 'QR', simulateOutcome: 'SUCCESS' });

    expect(verifyRes.statusCode).toBe(200);
    expect(verifyRes.body.success).toBe(true);
    expect(verifyRes.body.order.paymentStatus).toBe('SUCCESS');
    expect(mockPrisma.customerOrder.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['erp-so-2'] } },
        data: expect.objectContaining({ paymentStatus: 'PAID', amountPaid: 2360 })
      })
    );
  });

  it('requires ERP admin auth for Customer Portal admin endpoints', async () => {
    const unauth = await request(app).get('/api/customer-portal/admin/orders');
    expect(unauth.statusCode).toBe(401);

    mockPrisma.customerPortalOrder.findMany.mockResolvedValue([]);
    const authed = await request(app)
      .get('/api/customer-portal/admin/orders')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(authed.statusCode).toBe(200);
    expect(Array.isArray(authed.body.orders)).toBe(true);
  });

  it('fetches portal order details and syncs /sales/order quotation back to Customer Portal', async () => {
    mockPrisma.customerPortalOrder.findUnique.mockResolvedValue({
      id: 'po-10',
      orderNumber: 'CP-000010',
      customerId: 'cust-1',
      status: 'REQUESTED',
      subtotal: 42,
      discountAmount: 0,
      gstAmount: 4.7,
      packingCharges: 0,
      deliveryCharges: 0,
      otherCharges: 0,
      roundOff: 0.3,
      grandTotal: 47,
      items: [
        { id: 'i1', productId: 'p1', productCode: 'FP-0001', productName: 'DESI MALAI', quantity: 1, unitPrice: 20, gstRate: 18, uomName: 'pcs' },
        { id: 'i2', productId: 'p2', productCode: 'FP-0002', productName: 'Kesar Malai', quantity: 1, unitPrice: 22, gstRate: 5, uomName: 'pcs' }
      ],
      customer: { id: 'cust-1', name: 'BLU GROVES' }
    });

    const getRes = await request(app)
      .get('/api/customer-portal/admin/orders/po-10')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(getRes.statusCode).toBe(200);
    expect(getRes.body.orderNumber).toBe('CP-000010');
    expect(getRes.body.items).toHaveLength(2);

    mockPrisma.customerPortalOrder.update.mockResolvedValue({
      id: 'po-10',
      status: 'QUOTATION_SENT',
      erpQuotationId: 'erp-qt-10',
      grandTotal: 47,
      items: []
    });

    const syncRes = await request(app)
      .post('/api/customer-portal/admin/orders/po-10/sync-from-sales-order')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        erpOrderId: 'erp-qt-10',
        orderMode: 'QUOTATION',
        subtotal: 42,
        cgstAmount: 2.35,
        sgstAmount: 2.35,
        roundOff: 0.3,
        grandTotal: 47,
        items: [{ productId: 'p1', productName: 'DESI MALAI', quantity: 1, unitPrice: 20, gstRate: 18 }]
      });

    expect(syncRes.statusCode).toBe(200);
    expect(syncRes.body.status).toBe('QUOTATION_SENT');
    expect(mockPrisma.customerOrder.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'erp-qt-10' },
        data: { orderSource: 'CUSTOMER_PORTAL' }
      })
    );
  });
});
