const { getGstHubModule } = require('./gstHub.service');

const ALLOWED_MODULES = new Set(['sales', 'purchase', 'expense', 'asset']);

exports.getGstHubData = async (req, res, next) => {
  try {
    const rawModule = String(req.query.module || 'sales').trim().toLowerCase();
    const moduleKey = ALLOWED_MODULES.has(rawModule) ? rawModule : 'sales';
    const filters = {
      fy: req.query.fy || '',
      year: req.query.year || '',
      month: req.query.month || '',
      day: req.query.day || '',
      from: req.query.from || '',
      to: req.query.to || '',
    };
    const data = await getGstHubModule(moduleKey, filters);
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};
