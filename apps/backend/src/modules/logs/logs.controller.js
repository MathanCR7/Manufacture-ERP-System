const logger = require('../../utilities/logger');

exports.getSummary = (req, res, next) => {
  try {
    res.json(logger.getSummary());
  } catch (err) {
    next(err);
  }
};

exports.getFolders = (req, res, next) => {
  try {
    res.json({
      logRoot: logger.LOG_ROOT,
      folders: logger.listFolders(),
    });
  } catch (err) {
    next(err);
  }
};

exports.getLogs = (req, res, next) => {
  try {
    const result = logger.readLogs({
      folder: req.query.folder,
      file: req.query.file,
      level: req.query.level,
      method: req.query.method,
      status: req.query.status,
      search: req.query.search,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
      slowOnly: req.query.slowOnly,
      page: req.query.page,
      limit: req.query.limit,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
};

exports.exportLogs = (req, res, next) => {
  try {
    const format = req.query.format || 'csv';
    const { contentType, ext, body } = logger.exportLogs({
      folder: req.query.folder,
      file: req.query.file,
      level: req.query.level,
      method: req.query.method,
      status: req.query.status,
      search: req.query.search,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
      slowOnly: req.query.slowOnly,
    }, format);
    const label = String(req.query.folder || 'all').replace(/[^a-z0-9_-]/gi, '');
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Disposition', `attachment; filename="erp-logs-${label}-${stamp}.${ext}"`);
    res.send(body);
  } catch (err) {
    next(err);
  }
};

exports.clearLogs = (req, res, next) => {
  try {
    const { mode = 'folder', folder, file, olderThanDays } = req.body || req.query || {};
    const result = logger.clearLogs({ mode, folder, file, olderThanDays }, req.user);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message || 'Failed to clear logs.' });
  }
};
