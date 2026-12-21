'use strict';

const { ZodError } = require('zod');
const { parseExecutiveFilters } = require('./executive.filters');
const executiveService = require('./executive.service');
const { exportExcel, exportPdf } = require('./executive.export');

const DIM_LABELS = {
  customer: 'Customer',
  product: 'Product',
  productCategory: 'Product Category',
  supplier: 'Supplier',
  rawMaterial: 'Raw Material',
  productionLine: 'Production Line',
  batchStatus: 'Batch Status',
  orderStatus: 'Order Status',
  poStatus: 'PO Status',
  grnQcStatus: 'GRN QC Status',
  paymentStatus: 'Payment Status',
  expenseCategory: 'Expense Category',
  department: 'Department',
  salesEmployee: 'Sales Employee',
  stateCode: 'State',
};

function handle(fn) {
  return async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      const filters = parseExecutiveFilters(req.query);
      const data = await fn(filters, req.user, req);
      res.json(data);
    } catch (err) {
      if (err instanceof ZodError) {
        return res.status(400).json({
          error: 'Invalid executive dashboard filter parameters.',
          details: err.issues || err.errors || [],
        });
      }
      next(err);
    }
  };
}

class ExecutiveController {
  getFilters = async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store');
      const data = await executiveService.getFilterOptions();
      res.json(data);
    } catch (err) {
      next(err);
    }
  };

  getSummary = handle((filters, user) => executiveService.getSummary(filters, user));
  getSales = handle((filters) => executiveService.getSales(filters));
  getPurchase = handle((filters) => executiveService.getPurchase(filters));
  getInventory = handle((filters) => executiveService.getInventory(filters));
  getProduction = handle((filters) => executiveService.getProduction(filters));
  getQuality = handle((filters) => executiveService.getQuality(filters));
  getExpenses = handle((filters) => executiveService.getExpenses(filters));
  getFinance = handle((filters) => executiveService.getFinance(filters));
  getHr = handle((filters, user) => executiveService.getHr(filters, user));
  getAlerts = handle((filters) => executiveService.getAlerts(filters));

  exportDashboard = async (req, res, next) => {
    try {
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      const filters = parseExecutiveFilters(req.query);
      // Fetch all matching filtered rows for complete PDF/Excel exports (no 100-row cutoff)
      const exportFilters = { ...filters, page: 1, pageSize: 5000 };
      // Default to PDF (UI only offers PDF; explicit ?format=xlsx retained for API compatibility)
      const format = String(req.query.format || '').toLowerCase() === 'xlsx' ? 'xlsx' : 'pdf';

      // Resolve human-readable labels for applied dimension filters so PDF shows names instead of IDs
      let appliedFilters = [];
      if (exportFilters.activeDimKeys.length > 0) {
        const options = await executiveService.getFilterOptions();
        appliedFilters = exportFilters.activeDimKeys.map((key) => {
          const optList = Array.isArray(options[key]) ? options[key] : [];
          const vals = exportFilters.dims[key].map((v) => {
            const match = optList.find((o) => String(o.value) === String(v));
            return match?.label || v;
          });
          return { key, label: DIM_LABELS[key] || key, values: vals };
        });
      }

      // Sequential calls avoid saturating the PostgreSQL connection pool
      const summary = await executiveService.getSummary(exportFilters, req.user);
      const sales = await executiveService.getSales(exportFilters);
      const purchase = await executiveService.getPurchase(exportFilters);
      const inventory = await executiveService.getInventory(exportFilters);
      const production = await executiveService.getProduction(exportFilters);
      const quality = await executiveService.getQuality(exportFilters);
      const expenses = await executiveService.getExpenses(exportFilters);
      const finance = await executiveService.getFinance(exportFilters);
      const hr = await executiveService.getHr(exportFilters, req.user);
      const alerts = await executiveService.getAlerts(exportFilters);

      const bundle = {
        generatedAt: new Date().toISOString(),
        generatedBy: {
          name: req.user?.name || req.user?.username || req.user?.email || 'Management',
          role: req.user?.role || '',
        },
        range: exportFilters.range,
        appliedFilters,
        summary,
        sales,
        purchase,
        inventory,
        production,
        quality,
        expenses,
        finance,
        hr,
        alerts,
      };

      if (format === 'xlsx') {
        await exportExcel(bundle, res);
      } else {
        await exportPdf(bundle, res);
      }
    } catch (err) {
      if (err instanceof ZodError) {
        return res.status(400).json({ error: 'Invalid export filter parameters.', details: err.issues || [] });
      }
      next(err);
    }
  };
}

module.exports = new ExecutiveController();
