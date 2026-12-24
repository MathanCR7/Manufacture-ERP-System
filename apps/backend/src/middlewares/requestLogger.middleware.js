const crypto = require('crypto');
const logger = require('../utilities/logger');

// Common internet bot / crawler / vulnerability scanner 404 paths.
// Kept in logs/http/ for full audit, but not spammed as WARN in warnings/ or general/.
const BOT_PROBE_PATTERNS = [
  /^\/\.well-known(\/|$)/i,
  /^\/favicon\.ico$/i,
  /^\/robots\.txt$/i,
  /^\/sitemap\.xml$/i,
  /^\/autodiscover(\/|$)/i,
  /^\/ews(\/|$)/i,
  /^\/\.git(\/|$)/i,
  /^\/config\.json$/i,
  /^\/phpinfo\.php$/i,
  /^\/solr(\/|$)/i,
  /^\/cgi-bin(\/|$)/i,
  /^\/@vite(\/|$)/i,
  /^\/@fs(\/|$)/i,
  /^\/_next(\/|$)/i,
  /^\/_nuxt(\/|$)/i,
  /^\/webpack-dev-server(\/|$)/i,
  /^\/(api\/)?mcp(\/|$)/i,
  /^\/sse(\/|$)/i,
  /^\/api\/session\/properties$/i,
  /^\/api\/?$/i,
  /\/etc\/passwd/i,
];

function isBotProbe404(urlPath = '', statusCode = 0) {
  if (statusCode !== 404) return false;
  return BOT_PROBE_PATTERNS.some((re) => re.test(urlPath));
}

function requestLoggerMiddleware(req, res, next) {
  const start = process.hrtime.bigint();
  const requestId = req.headers['x-request-id']
    ? String(req.headers['x-request-id']).slice(0, 64)
    : crypto.randomUUID().slice(0, 12);

  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  res.on('finish', () => {
    if (req.method === 'OPTIONS') return;
    const urlPath = String(req.originalUrl || req.url || '').split('?')[0];
    if (urlPath.startsWith('/uploads') || urlPath.startsWith('/api/uploads')) return;

    const statusCode = res.statusCode || 200;
    // Skip self-polling GETs on /api/logs unless an error/unauthorized event occurs
    if (urlPath.startsWith('/api/logs') && statusCode < 400 && req.method === 'GET') return;

    const durationMs = Number(((Number(process.hrtime.bigint() - start)) / 1e6).toFixed(1));
    const moduleFolder = logger.resolveModuleFromPath(urlPath);
    const ip = String(req.ip || req.headers?.['x-forwarded-for'] || '').split(',')[0].trim() || undefined;

    const meta = {
      method: req.method,
      path: req.originalUrl || req.url,
      statusCode,
      durationMs,
      ip,
      module: moduleFolder,
      attemptedIdentifier: statusCode >= 400 && req._attemptedLoginId ? req._attemptedLoginId : undefined,
      userAgent: req.headers['user-agent'] ? String(req.headers['user-agent']).slice(0, 180) : undefined,
      query: req.query && Object.keys(req.query).length ? logger.redact(req.query) : undefined,
    };

    const msg = `${req.method} ${urlPath} ${statusCode} (${durationMs}ms)`;
    const securitySuffix = statusCode >= 400 && req._attemptedLoginId ? ` [user: ${req._attemptedLoginId}]` : '';

    // Always capture full HTTP stream
    logger.http(msg, meta, 'http');

    // Route meaningful module / security / error / slow events cleanly without duplicates
    if (statusCode >= 500) {
      if (!req._errorLogged) logger.error(`HTTP ${msg}`, meta, moduleFolder);
    } else if (statusCode === 401 || statusCode === 403) {
      logger.warn(`SECURITY ${msg}${securitySuffix}`, meta, 'security');
      if (moduleFolder === 'auth' && !req._errorLogged) {
        logger.warn(`AUTH ${msg}${securitySuffix}`, meta, 'auth');
      }
    } else if (isBotProbe404(urlPath, statusCode)) {
      // Keep bot probes out of warnings/ & general/ noise; already saved in http/
      return;
    } else if (statusCode >= 400 && urlPath !== '/api/health') {
      if (!req._errorLogged) logger.warn(`HTTP ${msg}`, meta, moduleFolder);
    } else if (durationMs >= logger.SLOW_REQUEST_MS) {
      logger.warn(`SLOW REQUEST ${msg}`, meta, moduleFolder);
    } else if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
      logger.info(`${moduleFolder.toUpperCase()} ${msg}`, meta, moduleFolder);
    }
  });

  next();
}

module.exports = requestLoggerMiddleware;
