const path = require('path');
const fs = require('fs');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const morgan = require('morgan');
const { env } = require('./config/env');
const { apiLimiter } = require('./middlewares/rateLimiters');
const { requireAuth } = require('./middlewares/auth');
const { errorHandler, notFoundHandler } = require('./middlewares/errorHandler');

const authRoutes = require('./routes/auth.routes');
const licenseRoutes = require('./routes/license.routes');
const dashboardRoutes = require('./routes/dashboard.routes');
const customersRoutes = require('./routes/customers.routes');
const usersRoutes = require('./routes/users.routes');
const rolesRoutes = require('./routes/roles.routes');
const erpsRoutes = require('./routes/erps.routes');
const billingRoutes = require('./routes/billing.routes');
const paymentsRoutes = require('./routes/payments.routes');
const auditRoutes = require('./routes/audit.routes');
const searchRoutes = require('./routes/search.routes');
const discountsRoutes = require('./routes/discounts.routes');
const paymentAdviceRoutes = require('./routes/paymentAdvice.routes');
const plansRoutes = require('./routes/plans.routes');
const complianceRoutes = require('./routes/compliance.routes');
const portalRoutes = require('./routes/portal.routes');

const app = express();

app.set('trust proxy', env.TRUST_PROXY);

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'same-origin' },
    contentSecurityPolicy: false,
  })
);
app.use(compression());
if (env.NODE_ENV !== 'test') {
  app.use(morgan(env.IS_PRODUCTION ? 'combined' : 'dev'));
}

const allowedOrigins = env.FRONTEND_URL.split(',')
  .map((s) => s.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) return callback(null, true);
      if (allowedOrigins.includes(origin)) return callback(null, true);
      if (!env.IS_PRODUCTION && /^http:\/\/localhost:\d+$/.test(origin)) return callback(null, true);
      return callback(new Error('Not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-api-key'],
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'erp-billing-portal', timestamp: new Date().toISOString() });
});

// Public / server-to-server routes
app.use('/api/license', licenseRoutes);
app.use('/api/plans', apiLimiter, plansRoutes);
app.use('/api/portal', apiLimiter, portalRoutes);
app.use('/api/auth', apiLimiter, authRoutes);

// Protected admin routes
app.use('/api/dashboard', apiLimiter, requireAuth, dashboardRoutes);
app.use('/api/customers', apiLimiter, requireAuth, customersRoutes);
app.use('/api/users', apiLimiter, requireAuth, usersRoutes);
app.use('/api/roles', apiLimiter, requireAuth, rolesRoutes);
app.use('/api/erps', apiLimiter, requireAuth, erpsRoutes);
app.use('/api/billing', apiLimiter, requireAuth, billingRoutes);
app.use('/api/payments', apiLimiter, requireAuth, paymentsRoutes);
app.use('/api/payment-advice', apiLimiter, requireAuth, paymentAdviceRoutes);
app.use('/api/discounts', apiLimiter, requireAuth, discountsRoutes);
app.use('/api/compliance', apiLimiter, requireAuth, complianceRoutes);
app.use('/api/audit-logs', apiLimiter, requireAuth, auditRoutes);
app.use('/api/search', apiLimiter, requireAuth, searchRoutes);

app.use('/api', notFoundHandler);

// Serve built React frontend when deployed as a single service (web/dist)
const webDistPath = path.resolve(__dirname, '../../web/dist');
if (fs.existsSync(webDistPath)) {
  app.use(express.static(webDistPath));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(webDistPath, 'index.html'));
  });
}

app.use(errorHandler);

module.exports = app;
