const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const routes = require('./routes');
const errorHandler = require('./middlewares/error.middleware');

const path = require('path');

if (typeof BigInt !== 'undefined' && !BigInt.prototype.toJSON) {
  // Ensure PostgreSQL BIGINT columns returned by Prisma raw SQL never crash Express res.json()
  // eslint-disable-next-line no-extend-native
  BigInt.prototype.toJSON = function toJSON() {
    const num = Number(this);
    return Number.isSafeInteger(num) ? num : this.toString();
  };
}

const app = express();

// Trust proxy header when running behind Nginx reverse proxy
app.set('trust proxy', 1);

// Global Middlewares
app.use(morgan('dev'));
app.use(compression({
  filter: (req, res) => {
    if (req.headers.accept && req.headers.accept === 'text/event-stream') {
      return false;
    }
    return compression.filter(req, res);
  }
}));
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: false,
  frameguard: false
}));

const configuredOrigins = process.env.FRONTEND_URL 
  ? process.env.FRONTEND_URL.split(',').map(s => s.trim()) 
  : ['http://localhost:5173', 'http://localhost:3000', 'https://erp.leonex.net', 'http://erp.leonex.net'];

app.use(cors({
  origin: (origin, callback) => {
    // Allow server-to-server, mobile apps, or same-origin reverse-proxied requests without an Origin header
    if (!origin) return callback(null, true);
    if (configuredOrigins.includes(origin)) return callback(null, true);
    if (origin.endsWith('.leonex.net') || origin === 'https://leonex.net') return callback(null, true);
    if (process.env.NODE_ENV !== 'production') return callback(null, true);
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Cache-Control', 'Pragma', 'x-webhook-signature', 'x-webhook-timestamp'],
}));
app.use(express.json({
  limit: '50mb',
  verify: (req, _res, buf) => {
    if (req.originalUrl && req.originalUrl.includes('/payments/cashfree/webhook')) {
      req.rawBody = buf.toString('utf8');
    }
  }
}));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Context Middleware (Must be before routes)
const contextMiddleware = require('./middlewares/context.middleware');
const requestLoggerMiddleware = require('./middlewares/requestLogger.middleware');
const { activityAuditMiddleware } = require('./middlewares/activityAudit.middleware');
app.use(contextMiddleware);
app.use(requestLoggerMiddleware);
app.use(activityAuditMiddleware);

// Root / Health check route
app.get('/', (req, res) => {
  res.json({
    status: 'success',
    message: 'Manufacturing ERP API is running',
    version: '1.0.0'
  });
});

// Static file serving for uploads (receipts, proof images, documents) with invoice fallback
app.use(['/uploads', '/api/uploads'], (req, res, next) => {
  res.removeHeader('X-Frame-Options');
  res.removeHeader('Content-Security-Policy');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.setHeader('Access-Control-Allow-Origin', '*');

  try {
    const fs = require('fs');
    const uploadsDir = path.resolve(path.join(__dirname, '../uploads'));
    let reqPath = '';
    try {
      reqPath = decodeURIComponent(req.path || '').split('?')[0];
    } catch (_) {
      return res.status(400).json({ error: 'Invalid file path' });
    }
    if (!reqPath || reqPath.includes('\0')) {
      try {
        const logger = require('./utilities/logger');
        const { notifySecurityEvent } = require('./utilities/securityAlert');
        const ip = String(req.ip || req.headers?.['x-forwarded-for'] || 'unknown').split(',')[0].trim();
        logger.warn(`PATH_TRAVERSAL_BLOCKED ${req.method} ${req.originalUrl || req.url} 400 (null byte)`, { ip, path: req.originalUrl || req.url, statusCode: 400 }, 'security');
        notifySecurityEvent({ eventType: 'PATH_TRAVERSAL_BLOCKED', ip, path: req.originalUrl || req.url, userAgent: req.headers?.['user-agent'], scope: 'uploads-null-byte', requestId: req.requestId }).catch(() => {});
      } catch (_) {}
      return res.status(400).json({ error: 'Invalid file path' });
    }

    const isInsideUploads = (candidatePath) => {
      const resolved = path.resolve(candidatePath);
      return resolved === uploadsDir || resolved.startsWith(uploadsDir + path.sep);
    };

    const relPath = reqPath.replace(/^\/+/, '');
    const cleanRelPath = relPath.replace(/^uploads\/?/, '');
    const normalizedRelLower = cleanRelPath.replace(/\\/g, '/').toLowerCase();

    // Sensitive Payment Invoice PDFs must ONLY be served via authenticated API routes
    if (normalizedRelLower === 'payment-invoices' || normalizedRelLower.startsWith('payment-invoices/') || normalizedRelLower.includes('/payment-invoices/')) {
      try {
        const logger = require('./utilities/logger');
        const ip = String(req.ip || req.headers?.['x-forwarded-for'] || 'unknown').split(',')[0].trim();
        logger.warn(`PROTECTED_UPLOAD_BLOCKED ${req.method} ${req.originalUrl || req.url} 403`, { ip, path: req.originalUrl || req.url, statusCode: 403 }, 'security');
      } catch (_) {}
      return res.status(403).json({ error: 'Payment Invoice PDFs require authentication.' });
    }

    const directPath = path.resolve(uploadsDir, relPath);
    const cleanDirectPath = path.resolve(uploadsDir, cleanRelPath);

    if (!isInsideUploads(directPath) || !isInsideUploads(cleanDirectPath)) {
      try {
        const logger = require('./utilities/logger');
        const { notifySecurityEvent } = require('./utilities/securityAlert');
        const ip = String(req.ip || req.headers?.['x-forwarded-for'] || 'unknown').split(',')[0].trim();
        logger.warn(`PATH_TRAVERSAL_BLOCKED ${req.method} ${req.originalUrl || req.url} 403`, { ip, path: req.originalUrl || req.url, statusCode: 403 }, 'security');
        notifySecurityEvent({ eventType: 'PATH_TRAVERSAL_BLOCKED', ip, path: req.originalUrl || req.url, userAgent: req.headers?.['user-agent'], scope: 'uploads-path-escape', requestId: req.requestId }).catch(() => {});
      } catch (_) {}
      return res.status(403).json({ error: 'Access denied' });
    }

    // 1. Check direct path on disk
    if (fs.existsSync(directPath) && fs.statSync(directPath).isFile()) {
      return res.sendFile(directPath);
    }

    if (fs.existsSync(cleanDirectPath) && fs.statSync(cleanDirectPath).isFile()) {
      return res.sendFile(cleanDirectPath);
    }

    const filename = path.basename(reqPath);
    if (!filename) return next();

    // Check employee photo/document subfolders by filename
    const employeesDir = path.join(uploadsDir, 'employees');
    if (fs.existsSync(employeesDir)) {
      const empDirs = fs.readdirSync(employeesDir, { withFileTypes: true });
      for (const ed of empDirs) {
        if (ed.isDirectory()) {
          const empFilePath = path.join(employeesDir, ed.name, filename);
          if (fs.existsSync(empFilePath) && fs.statSync(empFilePath).isFile()) {
            return res.sendFile(empFilePath);
          }
        }
      }
    }

    // 2. Extract clean PO reference number (e.g. PO-000019)
    const poMatch = filename.match(/(PO-\d+)/i) || reqPath.match(/(PO-\d+)/i) || filename.match(/(PO-[A-Za-z0-9]+)/i);
    const poRef = poMatch ? poMatch[1].toUpperCase() : null;

    // 3. Search in dedicated PO invoice subfolders (e.g. /invoices/PO-000019/...)
    if (poRef) {
      const pInvoicesPo = path.join(uploadsDir, 'invoices', poRef, filename);
      if (fs.existsSync(pInvoicesPo) && fs.statSync(pInvoicesPo).isFile()) {
        return res.sendFile(pInvoicesPo);
      }
      const pInvoicesPoLower = path.join(uploadsDir, 'invoices', poRef.toLowerCase(), filename);
      if (fs.existsSync(pInvoicesPoLower) && fs.statSync(pInvoicesPoLower).isFile()) {
        return res.sendFile(pInvoicesPoLower);
      }
    }

    // 4. Search in payments/ folder
    const pPayments = path.join(uploadsDir, 'payments', filename);
    if (fs.existsSync(pPayments) && fs.statSync(pPayments).isFile()) {
      return res.sendFile(pPayments);
    }

    // 5. Search in invoices/ root
    const pInvoices = path.join(uploadsDir, 'invoices', filename);
    if (fs.existsSync(pInvoices) && fs.statSync(pInvoices).isFile()) {
      return res.sendFile(pInvoices);
    }

    // 6. Search in root uploads/
    const pRoot = path.join(uploadsDir, filename);
    if (fs.existsSync(pRoot) && fs.statSync(pRoot).isFile()) {
      return res.sendFile(pRoot);
    }

    // 7. Dynamic scan across all subdirectories of invoices/
    const invoicesBase = path.join(uploadsDir, 'invoices');
    if (fs.existsSync(invoicesBase)) {
      const subdirs = fs.readdirSync(invoicesBase, { withFileTypes: true });
      for (const dirent of subdirs) {
        if (dirent.isDirectory()) {
          const candidate = path.join(invoicesBase, dirent.name, filename);
          if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
            return res.sendFile(candidate);
          }
        }
      }
    }
  } catch (_) {}

  next();
}, express.static(path.join(__dirname, '../uploads'), {
  setHeaders: (res) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.removeHeader('X-Frame-Options');
    res.removeHeader('Content-Security-Policy');
  }
}));

// Load domain routes
app.use('/api', routes);

// Global Error Handler
app.use(errorHandler);

module.exports = app;
