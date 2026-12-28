# ERP Connector Middleware (`license.js`)

Drop `license.js` into each of your 3 (or 4th, 5th…) isolated ERP Express backends.
It requires **Node 20.11+** and has **zero npm dependencies**.

## 1. Install
Copy `license.js` into your ERP backend (e.g. `src/middlewares/license.js`).

## 2. Configure `.env` on the ERP server
```env
BILLING_URL=https://billing.yourdomain.com
BILLING_API_KEY=ebk_your_unique_erp_key
BILLING_CACHE_TTL_MS=60000
BILLING_TIMEOUT_MS=4000
BILLING_FAIL_OPEN=false
```

## 3. Attach AFTER your existing login/auth middleware
```js
const { requireLicense } = require('./middlewares/license');

// Public routes remain untouched (login, health, webhooks)
app.use('/api/auth', authRoutes);

// Protected ERP routes verify license after req.user is populated
app.use('/api', yourExistingAuthMiddleware, requireLicense, yourErpRoutes);
```

If your ERP stores the logged-in user ID under a different field (e.g. `req.auth.employeeId`), use `createLicenseMiddleware`:
```js
const { createLicenseMiddleware } = require('./middlewares/license');
const requireLicense = createLicenseMiddleware({
  extractUserId: (req) => req.auth?.employeeId,
});
```

## 4. What happens if the central billing server is unreachable?
- **Cache hit (within 60 seconds):** Uses the cached decision (`allowed` or blocked) so temporary blips do not interrupt active users.
- **Cache miss / expired (default `BILLING_FAIL_OPEN=false`, fail-closed):** Returns HTTP `503` with `{ allowed: false, reason: 'BILLING_UNREACHABLE' }` and denies access. This prevents unverified or suspended users from bypassing billing during an outage.
- **Invalid API key (`401`):** Always fails closed with HTTP `503` (`BILLING_AUTH_FAILED`) and logs a configuration error.
- **Optional emergency override (`BILLING_FAIL_OPEN=true`):** Allows requests through when the central server is unreachable (never for invalid API keys). Only flip this temporarily during planned billing-server maintenance if zero downtime is preferred over strict enforcement.
