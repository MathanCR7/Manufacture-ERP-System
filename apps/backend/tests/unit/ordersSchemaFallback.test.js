const request = require('supertest');
const express = require('express');
const jwt = require('jsonwebtoken');

jest.mock('../../src/database/prisma', () => ({
  $queryRawUnsafe: jest.fn(),
  $executeRawUnsafe: jest.fn(),
  customerOrder: {
    findMany: jest.fn(),
    findFirst: jest.fn(),
    findUnique: jest.fn(),
    count: jest.fn()
  }
}));

const prisma = require('../../src/database/prisma');
const { ensureCustomerOrderSourceColumn } = require('../../src/database/migrations/ensure_customer_portal_schema');
const ordersRouter = require('../../src/modules/production/orders.routes');

const app = express();
app.use(express.json());
app.use('/api/orders', ordersRouter);
app.use((err, req, res, next) => {
  res.status(err.status || 500).json({ error: err.message || 'Internal Server Error' });
});

function makeToken() {
  return jwt.sign(
    { id: 'user-1', role: 'MAIN_MASTER', name: 'Admin' },
    process.env.JWT_SECRET || 'manufacturing-erp-super-secret-jwt-key-dev'
  );
}

describe('Orders Schema Compatibility & GET /api/orders Fallback', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('ensureCustomerOrderSourceColumn adds order_source if missing and returns true', async () => {
    prisma.$queryRawUnsafe.mockResolvedValueOnce([]);
    prisma.$executeRawUnsafe.mockResolvedValue(0);

    const ok = await ensureCustomerOrderSourceColumn(prisma, true);
    expect(ok).toBe(true);
    expect(prisma.$executeRawUnsafe).toHaveBeenCalledWith(
      expect.stringContaining('ADD COLUMN IF NOT EXISTS "order_source"')
    );
  });

  test('GET /api/orders recovers via ensureCustomerOrderSourceColumn when P2022 missing order_source occurs', async () => {
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    prisma.$executeRawUnsafe.mockResolvedValue(0);

    const p2022Err = new Error('The column `customer_orders.order_source` does not exist in the current database.');
    p2022Err.code = 'P2022';

    const mockOrder = {
      id: 'ord-1',
      referenceNo: 'CO-000001',
      docNo: 'INV-0001',
      type: 'Invoice',
      status: 'Delivered',
      grandTotal: 1500,
      totalSubtotal: 1500,
      paymentStatus: 'PAID',
      createdAt: new Date('2026-12-01T10:00:00Z'),
      deliveryDate: new Date('2026-12-01T10:00:00Z'),
      sourceOrderId: null,
      customer: { id: 'cust-1', name: 'Demo Store' },
      items: [],
      deliveries: []
    };

    prisma.customerOrder.findMany
      .mockRejectedValueOnce(p2022Err)
      .mockResolvedValueOnce([mockOrder]);

    const res = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${makeToken()}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].docNo).toBe('INV-0001');
  });

  test('GET /api/orders falls back to safe column select if ALTER TABLE lacks permissions', async () => {
    // Force ensureCustomerOrderSourceColumn to fail DDL permission
    prisma.$queryRawUnsafe.mockResolvedValue([]);
    prisma.$executeRawUnsafe.mockRejectedValue(new Error('permission denied for table customer_orders'));

    const p2022Err = new Error('The column `customer_orders.order_source` does not exist in the current database.');
    p2022Err.code = 'P2022';

    const safeOrder = {
      id: 'ord-2',
      referenceNo: 'CO-000002',
      docNo: 'SO-0001',
      type: 'Sales Order',
      status: 'Confirmed',
      grandTotal: 2500,
      totalSubtotal: 2500,
      paymentStatus: 'UNPAID',
      createdAt: new Date('2026-12-01T11:00:00Z'),
      deliveryDate: new Date('2026-12-02T11:00:00Z'),
      sourceOrderId: null,
      customer: { id: 'cust-2', name: 'Cafe One' },
      items: [],
      deliveries: []
    };

    prisma.customerOrder.findMany
      .mockRejectedValueOnce(p2022Err)
      .mockResolvedValueOnce([safeOrder]);

    const res = await request(app)
      .get('/api/orders')
      .set('Authorization', `Bearer ${makeToken()}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].orderSource).toBe('INTERNAL');
    expect(res.body[0].referenceNo).toBe('CO-000002');
  });
});
