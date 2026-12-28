const { evaluateLicense } = require('../src/lib/licenseEngine');
const { startOfDayIST } = require('../src/lib/dates');

function makeFixture({
  erpStatus = 'ACTIVE',
  accessActive = true,
  userActive = true,
  inactiveFrom = null,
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
      inactiveFrom,
      customer: {
        id: 'c1',
        code: 'VITTA_IND',
        name: 'VITTA INDUSTRIES',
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

  test('blocks with NO_ACCESS when externalUserId has no assignment', () => {
    const f = makeFixture();
    const res = evaluateLicense({ erpInstance: f.erpInstance, userAccess: null, invoices: [] });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('NO_ACCESS');
  });

  test('blocks with USER_INACTIVE when access disabled, user deactivated, or scheduled inactiveFrom reached (IST)', () => {
    expect(evaluateLicense({ ...makeFixture({ accessActive: false }), now: new Date('2026-12-02T00:00:00.000Z') }).reason).toBe('USER_INACTIVE');
    expect(evaluateLicense({ ...makeFixture({ userActive: false }), now: new Date('2026-12-02T00:00:00.000Z') }).reason).toBe('USER_INACTIVE');

    const sched = makeFixture({ inactiveFrom: startOfDayIST('2026-12-05') });
    expect(evaluateLicense({ ...sched, now: new Date('2026-12-04T18:29:00.000Z') }).allowed).toBe(true);
    const blocked = evaluateLicense({ ...sched, now: new Date('2026-12-04T18:30:00.000Z') });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('USER_INACTIVE');
    expect(blocked.contact.email).toBe('mathansethupathy@gmail.com');
  });

  test('blocks with SUSPENDED when company is suspended', () => {
    const res = evaluateLicense({ ...makeFixture({ companyStatus: 'SUSPENDED' }), now: new Date('2026-12-02T00:00:00.000Z') });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('SUSPENDED');
  });

  test('blocks with NOT_STARTED when company startDate is in the future', () => {
    const res = evaluateLicense({ ...makeFixture({ startDate: '2027-01-01T00:00:00.000Z' }), now: new Date('2026-12-28T00:00:00.000Z') });
    expect(res.allowed).toBe(false);
    expect(res.reason).toBe('NOT_STARTED');
  });

  test('allows unpaid invoice within grace days, blocks with OVERDUE after grace days', () => {
    const f = makeFixture({
      graceDays: 7,
      invoices: [
        {
          invoiceNumber: 'INV-202612-0001',
          status: 'UNPAID',
          dueDate: new Date('2026-12-01T00:00:00.000Z'),
          periodEnd: new Date('2026-12-31T00:00:00.000Z'),
          totalPaise: 212400,
          paidPaise: 0,
        },
      ],
    });
    expect(evaluateLicense({ ...f, now: new Date('2026-12-08T12:00:00.000Z') }).allowed).toBe(true);
    const blocked = evaluateLicense({ ...f, now: new Date('2026-12-09T00:00:00.000Z') });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('OVERDUE');
    expect(blocked.message).toMatch(/renewal required/i);
    expect(blocked.overdueInvoice.invoiceNumber).toBe('INV-202612-0001');
    expect(blocked.overdueInvoice.finalDate).toBe('2026-12-08');
    expect(blocked.contact).toEqual({
      email: 'mathansethupathy@gmail.com',
      phone: '9360163523',
      whatsapp: '9360163523',
    });
  });

  test('blocks with EXPIRED when prior paid subscription ended past grace days', () => {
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
    expect(evaluateLicense({ ...f, now: new Date('2026-12-07T00:00:00.000Z') }).allowed).toBe(true);
    const blocked = evaluateLicense({ ...f, now: new Date('2026-12-08T00:00:00.000Z') });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('EXPIRED');
    expect(blocked.message).toMatch(/renewal required/i);
    expect(blocked.contact.phone).toBe('9360163523');
  });

  test('blocks with NOT_BILLED when never billed past initial grace window', () => {
    const f = makeFixture({ graceDays: 7, startDate: '2026-12-01T00:00:00.000Z', invoices: [] });
    expect(evaluateLicense({ ...f, now: new Date('2026-12-08T00:00:00.000Z') }).allowed).toBe(true);
    const blocked = evaluateLicense({ ...f, now: new Date('2026-12-09T00:00:00.000Z') });
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('NOT_BILLED');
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
