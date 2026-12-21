'use strict';

const { ZodError } = require('zod');
const { parseExecutiveFilters } = require('./executive.filters');
const executiveService = require('./executive.service');
const { exportExcel, exportPdf } = require('./executive.export');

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
      const filters = parseExecutiveFilters(req.query);
      const format = filters.format || 'xlsx';
      const summary = await executiveService.getSummary(filters, req.user);
      const sales = await executiveService.getSales(filters);
      const purchase = await executiveService.getPurchase(filters);
      const inventory = await executiveService.getInventory(filters);
      const production = await executiveService.getProduction(filters);
      const quality = await executiveService.getQuality(filters);
      const expenses = await executiveService.getExpenses(filters);
      const finance = await executiveService.getFinance(filters);
      const hr = await executiveService.getHr(filters, req.user);
      const alerts = await executiveService.getAlerts(filters);
      const bundle = { generatedAt: new Date().toISOString(), range: filters.range, summary, sales, purchase, inventory, production, quality, expenses, finance, hr, alerts };

      if (format === 'pdf') {
        await exportPdf(bundle, res);
      } else {
        await exportExcel(bundle, res);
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
