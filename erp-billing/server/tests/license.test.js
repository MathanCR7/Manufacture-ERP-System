const { evaluateLicense } = require('../src/lib/licenseEngine');

function makeFixture({
  erpStatus = 'ACTIVE',
  accessActive = true,
  userActive = true,
  companyStatus = 'ACTIVE',
  graceDays = 7,
  startDate = '2026-12-01T00:00:00.000Z',
  paidThroughDate = null,
  invoices = [],
} = {}) {
  const erpInstance = { id: 'e1', code: 'MFG_ERP', name: 'Manufacturing ERP', status: erpStatus };
  const userAccess = {
    id: 'ua1',
    isActive: accessActive,
    externalUserId: '101',
    role: { id: 'r2', code: 'SUPERVISOR', name: 'Supervisor' },
    user: {
      id: 'u1',
      fullName: 'Arun',
      isActive: userActive,
      customer: {
        id: 'c1',
        code: 'ABC_MFG',
        name: 'ABC Manufacturing Pvt Ltd',
        status: companyStatus,
        graceDays,
        startDate: new Date(startDate),
        paidThroughDate: paidThroughDate ? new Date(paidThroughDate) : null,
      },
    },
  };
  return { erpInstance, userAccess, invoices };
}

describe('License & Access Blocking Engine', () => {
  test('allows active user with paid invoice', () => {
    const f = makeFixture({
      paidThroughDate: '2026-12-31T00:00:00.000Z',
      invoices: [
        {
          invoiceNumber: 'INV-202612-0001',
          status: 'PAID',
          dueDate: new Date('2026-12-01T00:00:00.000Z'),
          periodEnd: new Date('2026-12-31T00:00:00.000Z'),
          totalPaise: 212400,
          paidPaise: 212400,
        },
      ],
    });
    const res = evaluateLicense({ ...f, now: new Date('2026-12-15T10:00:00.000Z') });
    expect(res.allowed).toBe(true);
    expect(res.reason).toBeNull();
    expect(res.role.code).toBe('SUPERVISOR');
    expect(res.company.name).toBe('ABC Manufacturing Pvt Ltd');
  });

  test('blocks when API key maps to no ERP instance', () => {
    const res = evaluateLicense({ erpInstance: null, userAccess: null, invoices: [] });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('INVALID_API_KEY');
  });

  test('blocks when ERP instance is in maintenance/inactive', () => {
    const f = makeFixture({ erpStatus: 'MAINTENANCE' });
    const res = evaluateLicense({ ...f, now: new Date('2026-12-05T00:00:00.000Z') });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('ERP_INACTIVE');
  });

  test('blocks when externalUserId has no assignment', () => {
    const f = makeFixture();
    const res = evaluateLicense({ erpInstance: f.erpInstance, userAccess: null, invoices: [] });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('USER_NOT_FOUND');
  });

  test('blocks when user ERP access is disabled', () => {
    const f = makeFixture({ accessActive: false });
    const res = evaluateLicense({ ...f, now: new Date('2026-12-02T00:00:00.000Z') });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('ACCESS_DISABLED');
  });

  test('blocks when central user account is deactivated', () => {
    const f = makeFixture({ userActive: false });
    const res = evaluateLicense({ ...f, now: new Date('2026-12-02T00:00:00.000Z') });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('USER_DEACTIVATED');
  });

  test('blocks when company is suspended', () => {
    const f = makeFixture({ companyStatus: 'SUSPENDED' });
    const res = evaluateLicense({ ...f, now: new Date('2026-12-02T00:00:00.000Z') });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('COMPANY_SUSPENDED');
  });

  test('allows unpaid invoice within grace days, blocks strictly after grace days', () => {
    const invoice = {
      invoiceNumber: 'INV-202612-0001',
      status: 'UNPAID',
      dueDate: new Date('2026-12-01T00:00:00.000Z'),
      periodEnd: new Date('2026-12-31T00:00:00.000Z'),
      totalPaise: 212400,
      paidPaise: 0,
    };
    const f = makeFixture({ graceDays: 7, invoices: [invoice] });

    // Day 7 (Dec 8) — still within 7 grace days
    expect(evaluateLicense({ ...f, now: new Date('2026-12-08T12:00:00.000Z') }).allowed).toBe(true);

    // Day 8 (Dec 9) — beyond grace days -> blocked
    const blocked = evaluateLicense({ ...f, now: new Date('2026-12-09T00:00:00.000Z') });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('INVOICE_OVERDUE');
    expect(blocked.overdueInvoice.invoiceNumber).toBe('INV-202612-0001');
  });

  test('blocks when partial invoice exceeds grace days', () => {
    const f = makeFixture({
      graceDays: 5,
      invoices: [
        {
          invoiceNumber: 'INV-202612-0002',
          status: 'PARTIAL',
          dueDate: new Date('2026-12-01T00:00:00.000Z'),
          periodEnd: new Date('2026-12-31T00:00:00.000Z'),
          totalPaise: 200000,
          paidPaise: 50000,
        },
      ],
    });
    const res = evaluateLicense({ ...f, now: new Date('2026-12-07T00:00:00.000Z') });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('INVOICE_OVERDUE');
    expect(res.overdueInvoice.balancePaise).toBe(150000);
  });

  test('blocks when subscription expired past grace days with no open invoice', () => {
    const f = makeFixture({
      graceDays: 7,
      paidThroughDate: '2026-11-30T00:00:00.000Z',
      invoices: [
        {
          invoiceNumber: 'INV-202611-0001',
          status: 'PAID',
          dueDate: new Date('2026-11-01T00:00:00.000Z'),
          periodEnd: new Date('2026-11-30T00:00:00.000Z'),
          totalPaise: 212400,
          paidPaise: 212400,
        },
      ],
    });
    // Dec 7 is still inside 7-day grace window
    expect(evaluateLicense({ ...f, now: new Date('2026-12-07T00:00:00.000Z') }).allowed).toBe(true);
    // Dec 8 is expired
    const blocked = evaluateLicense({ ...f, now: new Date('2026-12-08T00:00:00.000Z') });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('SUBSCRIPTION_EXPIRED');
  });

  test('ignores VOID invoices during overdue evaluation', () => {
    const f = makeFixture({
      graceDays: 7,
      startDate: '2026-12-01T00:00:00.000Z',
      invoices: [
        {
          invoiceNumber: 'INV-202612-0001',
          status: 'VOID',
          dueDate: new Date('2026-11-01T00:00:00.000Z'),
          periodEnd: new Date('2026-11-30T00:00:00.000Z'),
          totalPaise: 212400,
          paidPaise: 0,
        },
      ],
    });
    expect(evaluateLicense({ ...f, now: new Date('2026-12-03T00:00:00.000Z') }).allowed).toBe(true);
  });
});
