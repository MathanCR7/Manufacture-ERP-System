const { getGstHubModule } = require('./gstHub.service');

const ALLOWED_MODULES = new Set(['sales', 'purchase', 'expense', 'asset']);

exports.getGstHubData = async (req, res, next) => {
  try {
    const rawModule = String(req.query.module || 'sales').trim().toLowerCase();
    const moduleKey = ALLOWED_MODULES.has(rawModule) ? rawModule : 'sales';
    const data = await getGstHubModule(moduleKey);
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};
