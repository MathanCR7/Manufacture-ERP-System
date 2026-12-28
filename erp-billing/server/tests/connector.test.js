const { createLicenseMiddleware, clearLicenseCache } = require('../../erp-connector/license');

function makeRes() {
  return {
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
}

describe('ERP Connector Middleware (license.js)', () => {
  const origFetch = global.fetch;

  beforeEach(() => {
    clearLicenseCache();
    process.env.BILLING_URL = 'https://billing.test';
    process.env.BILLING_API_KEY = 'ebk_mfg_testkey';
    process.env.BILLING_CACHE_TTL_MS = '60000';
    process.env.BILLING_FALLBACK_TTL_MS = '900000'; // 15 min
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
        company: { name: 'VITTA INDUSTRIES' },
        reason: null,
      }),
    }));

    const middleware = createLicenseMiddleware();
    const req1 = { user: { id: '101' } };
    const next1 = jest.fn();
    await middleware(req1, makeRes(), next1);
    expect(next1).toHaveBeenCalledTimes(1);
    expect(req1.license.allowed).toBe(true);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    const req2 = { user: { id: '101' } };
    const next2 = jest.fn();
    await middleware(req2, makeRes(), next2);
    expect(next2).toHaveBeenCalledTimes(1);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test('uses 15-minute stale-allow fallback when billing server goes unreachable after 60s cache expires', async () => {
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const realNow = Date.now;
    let fakeNow = realNow();
    Date.now = () => fakeNow;

    try {
      global.fetch = jest.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({ allowed: true, role: { code: 'SUPERVISOR' }, reason: null }),
      }));

      const middleware = createLicenseMiddleware();
      const next1 = jest.fn();
      await middleware({ user: { id: '201' } }, makeRes(), next1);
      expect(next1).toHaveBeenCalledTimes(1);

      // Advance 2 minutes (past 60s cache, inside 15m fallback) and simulate outage
      fakeNow += 2 * 60 * 1000;
      global.fetch = jest.fn(async () => {
        throw new Error('fetch failed');
      });

      const reqFallback = { user: { id: '201' } };
      const nextFallback = jest.fn();
      await middleware(reqFallback, makeRes(), nextFallback);
      expect(nextFallback).toHaveBeenCalledTimes(1);
      expect(reqFallback.license.staleFallback).toBe(true);

      // Advance beyond 15 minutes (16m total) -> must deny with 503
      fakeNow += 14 * 60 * 1000;
      const resExpired = makeRes();
      const nextExpired = jest.fn();
      await middleware({ user: { id: '201' } }, resExpired, nextExpired);
      expect(nextExpired).not.toHaveBeenCalled();
      expect(resExpired.statusCode).toBe(503);
      expect(resExpired.body.reason).toBe('BILLING_UNREACHABLE');
    } finally {
      Date.now = realNow;
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  test('returns 403 when central server blocks the user', async () => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ allowed: false, reason: 'OVERDUE', message: 'Overdue' }),
    }));

    const res = makeRes();
    const next = jest.fn();
    await createLicenseMiddleware()({ user: { id: '102' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(403);
    expect(res.body.reason).toBe('OVERDUE');
  });

  test('fails closed with 503 when unreachable and no cached allow exists', async () => {
    const errSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    global.fetch = jest.fn(async () => {
      throw new Error('fetch failed');
    });

    const res = makeRes();
    const next = jest.fn();
    await createLicenseMiddleware()({ user: { id: '103' } }, res, next);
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

    const res = makeRes();
    const next = jest.fn();
    await createLicenseMiddleware()({ user: { id: '104' } }, res, next);
    expect(next).not.toHaveBeenCalled();
    expect(res.statusCode).toBe(503);
    expect(res.body.reason).toBe('BILLING_AUTH_FAILED');
    errSpy.mockRestore();
  });
});
