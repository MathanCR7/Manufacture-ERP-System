# ERP Billing Console

One central portal that manages users, role pricing, subscriptions, invoices, payments, and license checks for your 3 (or 4th, 5th, Nth) isolated ERP hostings.

Your existing ERPs and their databases are **not** modified or merged.

```text
Admin Browser ──► React + Vite SPA ──► Node.js + Express API ──► Central PostgreSQL
                                                ▲
ERP 1 (Manufacturing) ──POST /api/license/check─┤
ERP 2 (Food)          ──POST /api/license/check─┤  (x-api-key per ERP)
ERP 3 (Retail)        ──POST /api/license/check─┘
```

## Folder Structure

```text
erp-billing/
├── docker-compose.yml            # Local central PostgreSQL (port 5433)
├── .gitignore
├── README.md
├── server/                       # Node.js + Express 5 + Prisma 6 + PostgreSQL
│   ├── .env.example
│   ├── package.json
│   ├── jest.config.js
│   ├── prisma/
│   │   ├── schema.prisma         # All 11 required tables
│   │   └── seed.js               # Admins, 5 roles, 3 industries/ERPs, ABC Mfg sample
│   ├── src/
│   │   ├── index.js              # Startup, env validation, graceful shutdown
│   │   ├── app.js                # Express app, helmet, CORS, rate limiters, routes
│   │   ├── config/env.js
│   │   ├── lib/
│   │   │   ├── prisma.js
│   │   │   ├── crypto.js         # API keys (SHA-256), OTP gen, DB-secret guard
│   │   │   ├── money.js          # Integer paise helpers + INR formatting
│   │   │   ├── dates.js          # UTC billing periods + month-end clamping
│   │   │   ├── billingEngine.js  # Pure GLOBAL / PER_ERP / GST / snapshot engine
│   │   │   ├── licenseEngine.js  # Pure access-blocking evaluator
│   │   │   └── audit.js
│   │   ├── middlewares/
│   │   │   ├── auth.js
│   │   │   ├── errorHandler.js
│   │   │   ├── rateLimiters.js
│   │   │   └── validate.js
│   │   ├── services/
│   │   │   ├── emailTemplates.js # Gmail / Outlook / mobile HTML templates
│   │   │   ├── mailer.js         # Nodemailer Gmail SMTP + dev OTP log fallback
│   │   │   ├── invoicePdf.js     # PDFKit invoice generator
│   │   │   ├── invoiceService.js # Preview, generate, bulk due, snapshots
│   │   │   └── scheduler.js      # Optional hourly AUTO_INVOICE runner
│   │   └── routes/
│   │       ├── auth.routes.js
│   │       ├── dashboard.routes.js
│   │       ├── customers.routes.js
│   │       ├── users.routes.js
│   │       ├── roles.routes.js
│   │       ├── erps.routes.js
│   │       ├── billing.routes.js
│   │       ├── payments.routes.js
│   │       ├── license.routes.js
│   │       └── audit.routes.js
│   └── tests/
│       ├── billing.test.js
│       ├── license.test.js
│       ├── auth.otp.test.js
│       └── helpers.test.js
├── web/                          # React 19 + Vite 8 + Tailwind 3 + Recharts
│   ├── package.json
│   ├── vite.config.js
│   └── src/
│       ├── App.jsx
│       ├── context/ (AuthContext, ToastContext)
│       ├── components/ (Layout, Modal, Badge)
│       ├── lib/ (api, format)
│       └── pages/ (Login, Dashboard, Companies, Users, Roles, Erps, Billing, Payments, AuditLogs)
├── erp-connector/                # Zero-dependency middleware for ERP backends
│   ├── license.js
│   └── README.md
├── deploy/
│   ├── nginx.billing.conf
│   ├── ecosystem.config.cjs
│   ├── backup.sh
│   └── Dockerfile
└── docs/
    ├── ARCHITECTURE.md
    ├── SETUP_GUIDE.md
    ├── CONNECTING_ERPS.md
    └── SECURITY_AND_BACKUP.md
```

## Quick Start (Local)

Requires **Node 20.11+** and **Docker** (or your own PostgreSQL 14+).

1. Copy `server/.env.example` to `server/.env` and fill in `JWT_SECRET`, `ADMIN1_*`, `ADMIN2_*`, `ERP1_URL`–`ERP3_URL`, and `SMTP_USER` / `SMTP_PASS` (Gmail App Password). If `SMTP_PASS` is empty in development, OTP codes print to the server terminal.
2. Start PostgreSQL & initialize:
   ```bash
   cd erp-billing
   docker compose up -d
   cd server
   npm install
   npm run setup      # prisma generate + db push + seed (prints 3 ERP API keys ONCE)
   npm run dev
   ```
3. Start the frontend in a second terminal:
   ```bash
   cd erp-billing/web
   npm install
   npm run dev        # open http://localhost:5173
   ```

## Run Automated Tests
```bash
cd erp-billing/server
npm test
```

## More Documentation
- [Architecture Diagram & Rules](docs/ARCHITECTURE.md)
- [Local & VPS Setup Guide (Nginx + HTTPS + PM2 / Docker)](docs/SETUP_GUIDE.md)
- [Connecting Your 3 (or More) ERPs](docs/CONNECTING_ERPS.md)
- [Database Backups & Security Checklist](docs/SECURITY_AND_BACKUP.md)

## Not Included
- Online payment gateway (payments are recorded manually).
- Single sign-on (ERP users keep their own ERP logins).
- Certified GST statutory tax invoice (no HSN/SAC or CGST/SGST/IGST split — consult your accountant).
