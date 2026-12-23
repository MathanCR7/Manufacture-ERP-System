// 1. MUST BE FIRST: Load env variables
const env = require('./config/env');
const logger = require('./utilities/logger');
logger.installConsoleBridge();

process.on('uncaughtException', (err) => {
  logger.fatal(`Uncaught Exception: ${err?.message || err}`, err, 'system');
  console.error('Uncaught Exception caught:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  logger.error(`Unhandled Rejection: ${reason?.message || reason}`, reason, 'system');
  console.error('Unhandled Rejection caught at:', promise, 'reason:', reason);
});

process.on('SIGTERM', () => {
  logger.info('Server received SIGTERM — shutting down gracefully', { pid: process.pid }, 'system');
});

process.on('SIGINT', () => {
  logger.info('Server received SIGINT — shutting down gracefully', { pid: process.pid }, 'system');
});

// 2. Load app (which uses Prisma)
const app = require('./app');
const { ensureProductionBatchesRedesignSchema } = require('./database/migrations/ensure_production_batches_redesign_schema');
const { ensureUserEmployeeMasterSchema } = require('./database/migrations/ensure_user_employee_master_schema');
const { ensureExpenseAndAssetSchema } = require('./database/migrations/ensure_expense_and_asset_schema');
const { ensureBankStatementSchema } = require('./database/migrations/ensure_bank_statement_schema');
const { ensureCustomerPortalSchema } = require('./database/migrations/ensure_customer_portal_schema');
const { ensurePaymentAdviceSchema } = require('./database/migrations/ensure_payment_advice_schema');
const { ensureSupplierEnhancedSchema } = require('./database/migrations/ensure_supplier_enhanced_schema');
const { ensureCustomerEnhancedSchema } = require('./database/migrations/ensure_customer_enhanced_schema');
const { ensureCrmSchema } = require('./database/migrations/ensure_crm_schema');
const { ensureFinanceViews } = require('./database/migrations/ensure_finance_views');
const { runAllEnsureMigrations } = require('./database/migrations/run_all_ensure_migrations');

app.listen(env.PORT, async () => {
  console.log(`🚀 Server running on port ${env.PORT}`);
  logger.info(`Server started on port ${env.PORT}`, { port: env.PORT, pid: process.pid, node: process.version, logRoot: logger.LOG_ROOT }, 'system');

  const migrations = [
    ['bank statement schema', ensureBankStatementSchema],
    ['expense/asset schema', ensureExpenseAndAssetSchema],
    ['production batches redesign schema', ensureProductionBatchesRedesignSchema],
    ['user employee master schema', ensureUserEmployeeMasterSchema],
    ['customer portal schema', ensureCustomerPortalSchema],
    ['payment advice schema', ensurePaymentAdviceSchema],
    ['supplier enhanced schema', ensureSupplierEnhancedSchema],
    ['customer enhanced schema', ensureCustomerEnhancedSchema],
    ['CRM schema', ensureCrmSchema],
    ['finance views', ensureFinanceViews],
    ['auto ensure migrations', runAllEnsureMigrations],
  ];

  for (const [label, fn] of migrations) {
    try {
      await fn();
      logger.info(`Startup check OK: ${label}`, { migration: label }, 'database');
    } catch (err) {
      logger.warn(`Startup check notice (${label}): ${err.message}`, { migration: label, error: err }, 'database');
      console.error(`Initial ${label} check notice:`, err.message);
    }
  }
});