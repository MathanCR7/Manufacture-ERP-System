# Connecting the 3 ERPs (and Future 4th, 5th…)

Each ERP remains completely separate with its own hosting and database.

## Rollout Checklist (One ERP at a Time)
1. **Add all existing customer companies and users** in the ERP Billing Console with each person's exact `externalUserId` from that ERP's database.
   - Any user missing from the central portal will be blocked immediately once `requireLicense` is enabled!
2. **Copy `erp-connector/license.js`** into the ERP backend (e.g., `src/middlewares/license.js`).
3. **Add environment variables** to that ERP backend's `.env`:
   ```env
   BILLING_URL=https://billing.yourdomain.com
   BILLING_API_KEY=<unique key for THIS ERP>
   BILLING_CACHE_TTL_MS=60000
   BILLING_TIMEOUT_MS=4000
   BILLING_FAIL_OPEN=false
   ```
4. **Mount the middleware** right after your existing authentication middleware (so `req.user.id` is set):
   ```js
   const { requireLicense } = require('./middlewares/license');
   app.use('/api', existingAuthMiddleware, requireLicense, protectedRoutes);
   ```
   Leave `/api/auth/login`, `/api/health`, and public endpoints outside `requireLicense`.
5. **Verify** using `curl`:
   ```bash
   curl -X POST https://billing.yourdomain.com/api/license/check \
     -H "Content-Type: application/json" \
     -H "x-api-key: <your_erp_key>" \
     -d '{"externalUserId":"101"}'
   ```
   Check the ERP Hosting page in the portal — `Last License Check` updates automatically.
6. **Repeat** for ERP 2 (Food), ERP 3 (Retail), and any future ERP 4+.

## Adding a 4th / 5th ERP Later
1. Open **ERP Hosting** in the Billing Console.
2. Click **Add Industry** (if new), then **Register ERP**.
3. Save the newly generated one-time API key.
4. Deploy `erp-connector/license.js` and the key to the new ERP backend.

## Rotating a Compromised Key
1. Open **ERP Hosting** → **Rotate Key** on the affected ERP.
2. The old key is invalidated **immediately**.
3. Update `BILLING_API_KEY` on that ERP server and restart it.

## Outage Behavior
- Within the 60-second cache TTL, previously verified users keep their cached answer.
- Once cache expires and the central server cannot be reached, `requireLicense` **fails closed** (HTTP `503`, `reason: BILLING_UNREACHABLE`) to prevent unauthorized use.
- Set `BILLING_FAIL_OPEN=true` only temporarily during planned maintenance if availability takes priority over enforcement.
