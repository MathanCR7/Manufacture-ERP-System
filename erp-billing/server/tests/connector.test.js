const { createLicenseMiddleware, clearLicenseCache } = require('../../erp-connector/license');

function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

describe('ERP Connector Middleware (license.js)', () => {
  const origFetch = global.fetch;

  beforeEach(() => {
    clearLicenseCache();
    process.env.BILLING_URL = 'https://billing.test';
    process.env.BILLING_API_KEY = 'ebk_mfg_testkey';
  });

  afterAll(() => {
    global.fetch = origFetch;
  });

  test('caches allowed decision for 60s and attaches req.license', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        allowed: true,
        role: { code: 'SUPERVISOR', name: 'Supervisor' },
        company: { name: 'ABC Manufacturing Pvt Ltd' },
        reason: null,
      }),
    }));

    const middleware = createLicenseMiddleware();
    const req1 = { user: { id: '101' } };
    const res1 = makeRes();
    const next1 = jest.fn();

    await middleware(req1, res1, next1);
    expect(next1).toHaveBeenCalledTimes(1);
    expect(req1.license.allowed).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Second call uses cache (no second network call)
    const req2 = { user: { id: '101' } };
    const res2 = makeRes();
    const next2 = jest.fn();
    await middleware(req2, res2, next2);
    expect(next2).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test('returns 403 when central server blocks the user', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ allowed: false, reason: 'INVOICE_OVERDUE', message: 'Overdue' }),
    }));

    const middleware = createLicenseMiddleware();
    const res = makeRes();
    const next = jest.fn();
    await middleware({ user: { id: '102' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body.reason).toBe('INVOICE_OVERDUE');
  });

  test('fails closed with 503 when central billing server is unreachable', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = jest.fn(async () => {
      throw new Error('fetch failed');
    });

    const middleware = createLicenseMiddleware();
    const res = makeRes();
    const next = jest.fn();
    await middleware({ user: { id: '103' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    expect(res.body.reason).toBe('BILLING_UNREACHABLE');
    errSpy.mockRestore();
  });

  test('fails closed with 503 when API key is rejected (401)', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = jest.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ allowed: false, reason: 'INVALID_API_KEY', message: 'Bad key' }),
    }));

    const middleware = createLicenseMiddleware();
    const res = makeRes();
    const next = jest.fn();
    await middleware({ user: { id: '104' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    expect(res.body.reason).toBe('BILLING_AUTH_FAILED');
    errSpy.mockRestore();
  });
});
