const AuditLogRepository = require('./audit.repository');

function parseFilters(query = {}) {
  return {
    dateFrom: query.dateFrom || '',
    dateTo: query.dateTo || '',
    userId: query.userId || '',
    role: query.role || '',
    action: query.action || '',
    tableName: query.tableName || '',
    ip: query.ip || '',
    search: query.search || '',
    sortBy: query.sortBy || 'createdAt',
    sortOrder: query.sortOrder || 'desc',
  };
}

class AuditLogController {
  async getAll(req, res, next) {
    try {
      const page = Math.max(1, parseInt(req.query.page, 10) || 1);
      const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 10));
      const filters = parseFilters(req.query);
      const result = await AuditLogRepository.getAuditLogs({ ...filters, page, limit });
      res.json(result);
    } catch (error) {
      next(error);
    }
  }

  async getFacets(req, res, next) {
    try {
      const facets = await AuditLogRepository.getFacets();
      res.json(facets);
    } catch (error) {
      next(error);
    }
  }

  async exportAll(req, res, next) {
    try {
      const filters = parseFilters(req.query);
      const result = await AuditLogRepository.getAuditLogs({ ...filters, page: 1, limit: 5000 });
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new AuditLogController();
