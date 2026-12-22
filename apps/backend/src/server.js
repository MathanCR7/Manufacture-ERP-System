// 1. MUST BE FIRST: Load env variables
const env = require('./config/env'); 

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception caught:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection caught at:', promise, 'reason:', reason);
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
  try {
    await ensureBankStatementSchema();
  } catch (err) {
    console.error('Initial bank statement schema check notice:', err.message);
  }
  try {
    await ensureExpenseAndAssetSchema();
  } catch (err) {
    console.error('Initial expense/asset schema check notice:', err.message);
  }
  try {
    await ensureProductionBatchesRedesignSchema();
  } catch (err) {
    console.error('Initial schema check notice:', err.message);
  }
  try {
    await ensureUserEmployeeMasterSchema();
  } catch (err) {
    console.error('Initial user schema check notice:', err.message);
  }
  try {
    await ensureCustomerPortalSchema();
  } catch (err) {
    console.error('Initial customer portal schema check notice:', err.message);
  }
  try {
    await ensurePaymentAdviceSchema();
  } catch (err) {
    console.error('Initial payment advice schema check notice:', err.message);
  }
  try {
    await ensureSupplierEnhancedSchema();
  } catch (err) {
    console.error('Initial supplier enhanced schema check notice:', err.message);
  }
  try {
    await ensureCustomerEnhancedSchema();
  } catch (err) {
    console.error('Initial customer enhanced schema check notice:', err.message);
  }
  try {
    await ensureCrmSchema();
  } catch (err) {
    console.error('Initial CRM schema check notice:', err.message);
  }
  try {
    await ensureFinanceViews();
  } catch (err) {
    console.error('Initial finance views check notice:', err.message);
  }
  try {
    // Auto-discovers and runs any additional ensure_*.js migration added in the future
    await runAllEnsureMigrations();
  } catch (err) {
    console.error('Auto ensure migrations check notice:', err.message);
  }
});