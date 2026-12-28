const logger = require('../utilities/logger');
const prisma = require('../database/prisma');

const errorHandler = async (err, req, res, next) => {
  // Directly log the raw error object so we don't miss anything (like undefined properties)
  console.error('\n[RAW ERROR CAUGHT BY MIDDLEWARE]:', err);

  const statusCode = (err?.code === 'LIMIT_FILE_SIZE' || err?.type === 'entity.too.large')
    ? 413
    : (Number(err?.status || err?.statusCode) || 500);
  const isClientError = statusCode >= 400 && statusCode < 500;
  const errorMessage = statusCode === 413
    ? 'Uploaded file or request payload is too large. Please upload a smaller file.'
    : (err?.message || (isClientError ? 'Request failed' : 'Something went wrong on the server'));

  // Persist structured log entry into folder-wise log report (+ errors/ or warnings/ mirror)
  try {
    const reqPath = req.originalUrl || req.url || 'unknown';
    const isPrismaErr = Boolean(err?.code && /^P\d{4}$/.test(String(err.code))) || /prisma/i.test(String(err?.name || ''));
    const folder = statusCode === 401 || statusCode === 403
      ? 'auth'
      : isPrismaErr
        ? 'database'
        : logger.resolveModuleFromPath(reqPath);
    const logMeta = {
      statusCode,
      code: err?.code || undefined,
      method: req.method || 'unknown',
      path: reqPath,
      ip: String(req.ip || req.headers['x-forwarded-for'] || '127.0.0.1'),
      module: folder,
      attemptedIdentifier: req._attemptedLoginId || undefined,
      error: isClientError ? undefined : err,
    };
    const userSuffix = req._attemptedLoginId ? ` [user: ${req._attemptedLoginId}]` : '';
    if (statusCode >= 500) {
      logger.error(`${req.method} ${reqPath} [${statusCode}]${userSuffix}: ${errorMessage}`, logMeta, folder);
      req._errorLogged = true;
    } else if (statusCode >= 400) {
      logger.warn(`${req.method} ${reqPath} [${statusCode}]${userSuffix}: ${errorMessage}`, logMeta, folder);
      req._errorLogged = true;
    }
  } catch (_) {}

  try {
    if (statusCode >= 500) {
      const userId = req.user?.id || null;
      const userRole = req.user?.role || null;
      const ip = req.ip || req.headers['x-forwarded-for'] || '127.0.0.1';

      await prisma.errorLog.create({
        data: {
          userId,
          userRole,
          message: err?.message || 'Unknown error occurred',
          stack: err?.stack || null,
          path: req.originalUrl || req.url || 'unknown',
          method: req.method || 'unknown',
          ip: String(ip)
        }
      });
    }
  } catch (dbErr) {
    logger.error(`Failed to save error log in database: ${dbErr.message}`, dbErr, 'database');
    console.error('Failed to save error log in database:', dbErr.message);
  }

  let defaultName = 'InternalServerError';
  let defaultCode = 'INTERNAL_ERROR';

  if (statusCode === 400) {
    defaultName = 'BadRequest';
    defaultCode = 'BAD_REQUEST';
  } else if (statusCode === 401) {
    defaultName = 'Unauthorized';
    defaultCode = 'UNAUTHORIZED';
  } else if (statusCode === 403) {
    defaultName = 'Forbidden';
    defaultCode = 'FORBIDDEN';
  } else if (statusCode === 404) {
    defaultName = 'NotFound';
    defaultCode = 'NOT_FOUND';
  } else if (isClientError) {
    defaultName = 'ClientError';
    defaultCode = 'CLIENT_ERROR';
  }

  res.status(statusCode).json({
    error: isClientError ? errorMessage : (err?.name || defaultName),
    message: errorMessage,
    code: err?.code || defaultCode,
    ...(err?.contact ? { contact: err.contact } : {})
  });
};

module.exports = errorHandler;
