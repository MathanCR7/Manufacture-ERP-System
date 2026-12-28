process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_unit_tests_only_123456';
process.env.COOKIE_SECURE = 'false';
process.env.OTP_TTL_SECONDS = '60';
process.env.OTP_RESEND_COOLDOWN_SECONDS = '30';
process.env.OTP_EMAIL = 'mathansethupathy@gmail.com';
process.env.ADMIN1_USERNAME = 'Mathan';
process.env.ADMIN1_PHONE = '9360163523';
process.env.SUPPORT_PHONE = '9360163523';

const request = require('supertest');

// Mock Prisma & mailer so OTP login flow tests run fast and deterministically without SMTP or a live DB.
const state = {
  admin: null,
  otps: [],
  auditLogs: [],
};

let sentOtp = null;
let lastMailPayload = null;

jest.mock('../src/services/mailer', () => ({
  sendOtpEmail: jest.fn(async (payload) => {
    sentOtp = payload.otpCode;
    lastMailPayload = payload;
    return { delivered: true, devLogged: false };
  }),
  sendInvoiceEmail: jest.fn(async () => ({ delivered: true, devLogged: false })),
  sendRenewalReminderEmail: jest.fn(async () => ({ delivered: true, devLogged: false })),
  isSmtpConfigured: () => true,
}));

jest.mock('../src/lib/prisma', () => ({
  admin: {
    findUnique: jest.fn(async ({ where }) => {
      if (!state.admin) return null;
      if (where.username && state.admin.username === where.username) return state.admin;
      if (where.id && state.admin.id === where.id) return state.admin;
      return null;
    }),
    update: jest.fn(async ({ where, data }) => {
      if (state.admin && state.admin.id === where.id) {
        state.admin = { ...state.admin, ...data };
      }
      return state.admin;
    }),
    findFirst: jest.fn(async ({ where }) => {
      if (!state.admin) return null;
      if (where.isActive !== undefined && state.admin.isActive !== where.isActive) return null;
      return state.admin;
    }),
  },
  otp: {
    create: jest.fn(async ({ data }) => {
      const rec = { id: `otp_${state.otps.length + 1}`, ...data, usedAt: null, createdAt: new Date() };
      state.otps.push(rec);
      return rec;
    }),
    findUnique: jest.fn(async ({ where }) => {
      const rec = state.otps.find((o) => o.id === where.id);
      if (!rec) return null;
      return { ...rec, admin: state.admin };
    }),
    findFirst: jest.fn(async ({ where }) => {
      const matches = state.otps.filter((o) => {
        if (where.adminId && o.adminId !== where.adminId) return false;
        if (where.purpose && o.purpose !== where.purpose) return false;
        return true;
      });
      if (matches.length === 0) return null;
      return matches[matches.length - 1];
    }),
    update: jest.fn(async ({ where, data }) => {
      const rec = state.otps.find((o) => o.id === where.id);
      if (!rec) return null;
      if (data.attempts?.increment) rec.attempts += data.attempts.increment;
      if (data.usedAt !== undefined) rec.usedAt = data.usedAt;
      return rec;
    }),
    updateMany: jest.fn(async ({ where, data }) => {
      let count = 0;
      for (const rec of state.otps) {
        if (where.id && rec.id !== where.id) continue;
        if (where.adminId && rec.adminId !== where.adminId) continue;
        if (where.purpose && rec.purpose !== where.purpose) continue;
        if (where.usedAt === null && rec.usedAt !== null) continue;
        Object.assign(rec, data);
        count += 1;
      }
      return { count };
    }),
  },
  auditLog: {
    create: jest.fn(async ({ data }) => {
      state.auditLogs.push(data);
      return data;
    }),
  },
}));

const app = require('../src/app');

describe('Passwordless 1-Minute Email OTP Auth Flow', () => {
  beforeEach(() => {
    state.otps = [];
    state.auditLogs = [];
    sentOtp = null;
    lastMailPayload = null;
    state.admin = {
      id: 'adm_1',
      username: 'mathan',
      displayName: 'Mathan',
      passwordHash: 'unused_hash',
      isActive: true,
    };
  });

  test('rejects unknown username and does not send OTP', async () => {
    const res = await request(app).post('/api/auth/request-otp').send({ username: 'stranger' });
    expect(res.status).toBe(401);
    expect(sentOtp).toBeNull();
  });

  test('allows requesting OTP using registered OTP_EMAIL', async () => {
    const res = await request(app)
      .post('/api/auth/request-otp')
      .send({ username: 'mathansethupathy@gmail.com' });
    expect(res.status).toBe(200);
    expect(res.body.username).toBe('mathan');
    expect(sentOtp).toMatch(/^\d{6}$/);
  });

  test('allows requesting OTP using registered mobile/WhatsApp number (with or without +91)', async () => {
    const res1 = await request(app)
      .post('/api/auth/request-otp')
      .send({ username: '9360163523' });
    expect(res1.status).toBe(200);
    expect(res1.body.username).toBe('mathan');
    expect(sentOtp).toMatch(/^\d{6}$/);

    // Reset cooldown to test +91 formatted input
    state.otps = [];
    sentOtp = null;
    const res2 = await request(app)
      .post('/api/auth/request-otp')
      .send({ username: '+91 93601 63523' });
    expect(res2.status).toBe(200);
    expect(res2.body.username).toBe('mathan');
    expect(sentOtp).toMatch(/^\d{6}$/);
  });

  test('completes passwordless username -> 1-min OTP -> httpOnly JWT cookie -> /me -> logout', async () => {
    const agent = request.agent(app);

    const unauth = await agent.get('/api/auth/me');
    expect(unauth.status).toBe(401);

    // Case-insensitive username, NO password needed!
    const reqRes = await agent.post('/api/auth/request-otp').send({ username: 'Mathan' });
    expect(reqRes.status).toBe(200);
    expect(reqRes.body.challengeId).toBeTruthy();
    expect(reqRes.body.expiresInSeconds).toBe(60);
    expect(reqRes.body.resendCooldownSeconds).toBe(30);
    expect(reqRes.body.otp).toBeUndefined();
    expect(sentOtp).toMatch(/^\d{6}$/);
    expect(lastMailPayload.adminDisplayName).toBe('Mathan');
    expect(lastMailPayload.isResend).toBe(false);

    // Verify stored OTP is hashed, never plaintext, and TTL is ~60 seconds
    expect(state.otps[0].codeHash).not.toBe(sentOtp);
    const ttlMs = state.otps[0].expiresAt.getTime() - state.otps[0].createdAt.getTime();
    expect(ttlMs).toBeGreaterThanOrEqual(59000);
    expect(ttlMs).toBeLessThanOrEqual(61000);

    // Verify OTP sets httpOnly cookie
    const verifyRes = await agent
      .post('/api/auth/verify-otp')
      .send({ challengeId: reqRes.body.challengeId, otp: sentOtp });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.admin.username).toBe('mathan');
    const cookies = verifyRes.headers['set-cookie'].join(';');
    expect(cookies).toMatch(/eb_session=/);
    expect(cookies).toMatch(/HttpOnly/i);

    // Replay same OTP fails (single use)
    const replayRes = await agent
      .post('/api/auth/verify-otp')
      .send({ challengeId: reqRes.body.challengeId, otp: sentOtp });
    expect(replayRes.status).toBe(401);

    // Cannot resend from a challenge that already succeeded in signing in
    state.otps[0].resendAvailableAt = new Date(Date.now() - 1000);
    const postLoginResend = await agent
      .post('/api/auth/resend-otp')
      .send({ challengeId: reqRes.body.challengeId });
    expect(postLoginResend.status).toBe(400);

    // Protected route works with cookie
    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.admin.username).toBe('mathan');

    // Logout clears cookie
    const outRes = await agent.post('/api/auth/logout');
    expect(outRes.status).toBe(200);
    const afterLogout = await agent.get('/api/auth/me');
    expect(afterLogout.status).toBe(401);
  });

  test('enforces 5 maximum OTP attempts and allows resend after cooldown', async () => {
    const reqRes = await request(app).post('/api/auth/request-otp').send({ username: 'Mathan' });
    const challengeId = reqRes.body.challengeId;
    const wrongOtp = sentOtp === '000000' ? '111111' : '000000';

    for (let i = 1; i <= 4; i++) {
      const res = await request(app).post('/api/auth/verify-otp').send({ challengeId, otp: wrongOtp });
      expect(res.status).toBe(401);
      expect(res.body.attemptsRemaining).toBe(5 - i);
    }

    const fifth = await request(app).post('/api/auth/verify-otp').send({ challengeId, otp: wrongOtp });
    expect(fifth.status).toBe(429);

    // Even the correct OTP is now rejected
    const afterLock = await request(app).post('/api/auth/verify-otp').send({ challengeId, otp: sentOtp });
    expect(afterLock.status).toBe(401);

    // After 30s cooldown, resend issues a fresh OTP
    state.otps[0].resendAvailableAt = new Date(Date.now() - 1000);
    const resendRes = await request(app).post('/api/auth/resend-otp').send({ challengeId });
    expect(resendRes.status).toBe(200);
    expect(resendRes.body.expiresInSeconds).toBe(60);
    expect(lastMailPayload.isResend).toBe(true);
  }, 20000);

  test('enforces 30s cooldown, 1-minute expiry, and resend after expiry', async () => {
    const reqRes = await request(app).post('/api/auth/request-otp').send({ username: 'Mathan' });
    const challengeId = reqRes.body.challengeId;

    // Immediate resend & duplicate /login blocked by 30s cooldown
    const fastResend = await request(app).post('/api/auth/resend-otp').send({ challengeId });
    expect(fastResend.status).toBe(429);
    const fastLogin = await request(app).post('/api/auth/login').send({ username: 'Mathan' });
    expect(fastLogin.status).toBe(429);

    // Simulate 1-minute expiry
    state.otps[0].expiresAt = new Date(Date.now() - 1000);
    const expiredRes = await request(app).post('/api/auth/verify-otp').send({ challengeId, otp: sentOtp });
    expect(expiredRes.status).toBe(401);
    expect(expiredRes.body.expired).toBe(true);

    // Resend after cooldown succeeds and returns new valid 1-minute OTP
    state.otps[0].resendAvailableAt = new Date(Date.now() - 1000);
    const okResend = await request(app).post('/api/auth/resend-otp').send({ challengeId });
    expect(okResend.status).toBe(200);
    expect(okResend.body.challengeId).not.toBe(challengeId);

    const verifyNew = await request(app)
      .post('/api/auth/verify-otp')
      .send({ challengeId: okResend.body.challengeId, otp: sentOtp });
    expect(verifyNew.status).toBe(200);
    expect(verifyNew.body.admin.username).toBe('mathan');
  });
});
