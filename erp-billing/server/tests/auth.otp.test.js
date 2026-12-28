process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test_jwt_secret_key_for_unit_tests_only_123456';
process.env.COOKIE_SECURE = 'false';

const bcrypt = require('bcrypt');
const request = require('supertest');

// Mock Prisma & mailer so OTP login flow tests run fast and deterministically without SMTP or a live DB.
const state = {
  admin: null,
  otps: [],
  auditLogs: [],
};

let sentOtp = null;

jest.mock('../src/services/mailer', () => ({
  sendOtpEmail: jest.fn(async ({ otpCode }) => {
    sentOtp = otpCode;
    return { delivered: true, devLogged: false };
  }),
  sendInvoiceEmail: jest.fn(async () => ({ delivered: true, devLogged: false })),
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

describe('OTP Two-Step Auth Flow', () => {
  beforeEach(async () => {
    state.otps = [];
    state.auditLogs = [];
    sentOtp = null;
    state.admin = {
      id: 'adm_1',
      username: 'admin1',
      displayName: 'Primary Admin',
      passwordHash: await bcrypt.hash('CorrectHorse#123', 6),
      isActive: true,
    };
  });

  test('rejects invalid password and does not send OTP', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'admin1', password: 'wrong' });
    expect(res.status).toBe(401);
    expect(sentOtp).toBeNull();
  });

  test('completes password -> OTP -> httpOnly JWT cookie -> /me -> logout', async () => {
    const agent = request.agent(app);

    // Unauthenticated /me fails
    const unauth = await agent.get('/api/auth/me');
    expect(unauth.status).toBe(401);

    // Step 1: password login dispatches 6-digit OTP
    const loginRes = await agent
      .post('/api/auth/login')
      .send({ username: 'admin1', password: 'CorrectHorse#123' });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.challengeId).toBeTruthy();
    expect(loginRes.body.otp).toBeUndefined();
    expect(sentOtp).toMatch(/^\d{6}$/);

    // Verify stored OTP is hashed, never plaintext
    expect(state.otps[0].codeHash).not.toBe(sentOtp);

    // Step 2: verify OTP sets httpOnly cookie
    const verifyRes = await agent
      .post('/api/auth/verify-otp')
      .send({ challengeId: loginRes.body.challengeId, otp: sentOtp });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.admin.username).toBe('admin1');
    const cookies = verifyRes.headers['set-cookie'].join(';');
    expect(cookies).toMatch(/eb_session=/);
    expect(cookies).toMatch(/HttpOnly/i);

    // Replay same OTP fails (single use)
    const replayRes = await agent
      .post('/api/auth/verify-otp')
      .send({ challengeId: loginRes.body.challengeId, otp: sentOtp });
    expect(replayRes.status).toBe(401);

    // Protected route works with cookie
    const meRes = await agent.get('/api/auth/me');
    expect(meRes.status).toBe(200);
    expect(meRes.body.admin.username).toBe('admin1');

    // Logout clears cookie
    const outRes = await agent.post('/api/auth/logout');
    expect(outRes.status).toBe(200);
    const afterLogout = await agent.get('/api/auth/me');
    expect(afterLogout.status).toBe(401);
  });

  test('enforces 5 maximum OTP attempts', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin1', password: 'CorrectHorse#123' });
    const challengeId = loginRes.body.challengeId;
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
  }, 20000);

  test('enforces 30-second resend cooldown and rejects expired OTPs', async () => {
    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ username: 'admin1', password: 'CorrectHorse#123' });
    const challengeId = loginRes.body.challengeId;

    // Immediate resend blocked
    const fastResend = await request(app).post('/api/auth/resend-otp').send({ challengeId });
    expect(fastResend.status).toBe(429);
    expect(fastResend.body.retryAfterSeconds).toBeGreaterThan(0);

    // Simulate cooldown elapsed -> resend succeeds
    state.otps[0].resendAvailableAt = new Date(Date.now() - 1000);
    const okResend = await request(app).post('/api/auth/resend-otp').send({ challengeId });
    expect(okResend.status).toBe(200);
    expect(okResend.body.challengeId).not.toBe(challengeId);

    // Expire the newly issued OTP
    state.otps[1].expiresAt = new Date(Date.now() - 1000);
    const expiredRes = await request(app)
      .post('/api/auth/verify-otp')
      .send({ challengeId: okResend.body.challengeId, otp: sentOtp });
    expect(expiredRes.status).toBe(401);
  });
});
