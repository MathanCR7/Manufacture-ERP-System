function errorHandler(err, req, res, _next) {
  if (res.headersSent) return;

  // Prisma known request errors
  if (err && err.code === 'P2002') {
    const fields = Array.isArray(err.meta?.target) ? err.meta.target.join(', ') : err.meta?.target || 'field';
    return res.status(409).json({
      error: `A record with that ${fields} already exists.`,
      code: 'CONFLICT',
    });
  }
  if (err && err.code === 'P2025') {
    return res.status(404).json({ error: 'Record not found.', code: 'NOT_FOUND' });
  }
  if (err && err.code === 'P2003') {
    return res.status(409).json({
      error: 'Cannot complete operation because related records exist.',
      code: 'FK_CONSTRAINT',
    });
  }

  if (err?.message === 'Not allowed by CORS') {
    return res.status(403).json({ error: 'Origin not allowed by CORS' });
  }

  const status = Number(err?.status || err?.statusCode || 500);
  if (status >= 500) {
    console.error('[SERVER_ERROR]', req.method, req.originalUrl, err);
  }

  return res.status(status).json({
    error: status >= 500 && process.env.NODE_ENV === 'production'
      ? 'Internal server error'
      : err?.message || 'Internal server error',
    ...(err?.code ? { code: err.code } : {}),
  });
}

function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

module.exports = { errorHandler, notFoundHandler };
