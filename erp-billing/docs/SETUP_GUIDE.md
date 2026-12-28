# Setup Guide (Local & VPS)

## A. Local Computer Setup

### Prerequisites
- Node.js `20.11+`
- Docker Desktop (or a local PostgreSQL `14+` server)
- Optional: Gmail App Password (Google Account → Security → 2-Step Verification → App passwords)

### Steps
1. Configure environment variables:
   ```bash
   cd erp-billing/server
   cp .env.example .env
   ```
   Generate a strong `JWT_SECRET`:
   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```
   Update `ADMIN1_USERNAME`, `ADMIN1_PASSWORD`, `ADMIN2_USERNAME`, `ADMIN2_PASSWORD`, `OTP_EMAIL`, `SMTP_USER`, `SMTP_PASS`, `ERP1_URL`, `ERP2_URL`, and `ERP3_URL`.

2. Start PostgreSQL (Docker):
   ```bash
   cd erp-billing
   docker compose up -d
   ```
   *(If using an existing local PostgreSQL without Docker, create database `erp_billing` and update `DATABASE_URL` in `server/.env`.)*

3. Push schema, generate Prisma Client, and seed:
   ```bash
   cd erp-billing/server
   npm install
   npm run setup
   ```
   Save the 3 ERP API keys printed to the terminal — they are shown **once** and stored only as SHA-256 hashes.

4. Start API server:
   ```bash
   npm run dev
   ```

5. Start React frontend (second terminal):
   ```bash
   cd erp-billing/web
   npm install
   npm run dev
   ```
   Open `http://localhost:5173`. If `SMTP_PASS` is blank in dev mode, read the 6-digit OTP from the backend terminal.

---

## B. VPS Deployment (Ubuntu + Nginx + PM2 + HTTPS)

1. Install Node 20, PostgreSQL 15+, Nginx, Certbot, and PM2 on the VPS.
2. Create a dedicated PostgreSQL user & database (`erp_billing`).
3. Clone/upload `erp-billing/` to `/opt/erp-billing`.
4. Build the frontend:
   ```bash
   cd /opt/erp-billing/web
   npm ci
   npm run build
   ```
5. Configure `/opt/erp-billing/server/.env`:
   - `NODE_ENV=production`
   - `COOKIE_SECURE=true`
   - `FRONTEND_URL=https://billing.yourdomain.com`
   - Filled `SMTP_USER` and `SMTP_PASS` (mandatory in production)
   - Strong `JWT_SECRET` and admin passwords
   - `AUTO_INVOICE=false` initially (turn `true` only after verifying customer/user data!)
6. Install backend, push schema, and seed:
   ```bash
   cd /opt/erp-billing/server
   npm ci
   npm run setup
   ```
7. Start with PM2:
   ```bash
   cd /opt/erp-billing
   pm2 start deploy/ecosystem.config.cjs
   pm2 save
   pm2 startup
   ```
8. Configure Nginx:
   ```bash
   sudo cp deploy/nginx.billing.conf /etc/nginx/sites-available/erp-billing
   # edit server_name to billing.yourdomain.com
   sudo ln -s /etc/nginx/sites-available/erp-billing /etc/nginx/sites-enabled/
   sudo nginx -t && sudo systemctl reload nginx
   sudo certbot --nginx -d billing.yourdomain.com
   ```
   HTTPS is required so browsers send the `Secure` `httpOnly` JWT session cookie.

## C. Alternative: Docker Deployment
Build and run the combined API + static SPA container:
```bash
cd erp-billing
docker build -f deploy/Dockerfile -t erp-billing:latest .
docker run -d --name erp-billing --env-file server/.env -p 4000:4000 erp-billing:latest
```
Place Nginx + Certbot in front of port `4000`.
