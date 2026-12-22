const fs = require('fs');
const path = require('path');
const defaultPrisma = require('../prisma');

const MIGRATIONS_DIR = __dirname;

// One-shot legacy scripts that auto-execute on require() and do not export an ensure* function.
const SKIP_AUTO_DISCOVERY = new Set([
  'ensure_production_order_completion_schema.js',
  'ensure_sales_raw_materials_schema.js',
  'run_all_ensure_migrations.js',
]);

// Preferred execution order; any newly added ensure_*.js runs automatically after these
// and before ensure_finance_views.js (views always run last).
const ORDERED_PREFIX = [
  'ensure_bank_statement_schema.js',
  'ensure_expense_and_asset_schema.js',
  'ensure_supplier_enhanced_schema.js',
  'ensure_customer_enhanced_schema.js',
  'ensure_crm_schema.js',
  'ensure_production_batches_redesign_schema.js',
  'ensure_user_employee_master_schema.js',
  'ensure_customer_portal_schema.js',
  'ensure_payment_advice_schema.js',
];

const ALWAYS_LAST = ['ensure_finance_views.js'];

/**
 * Discovers all additive idempotent ensure_*.js migration scripts in order.
 */
function discoverEnsureMigrationFiles(dir = MIGRATIONS_DIR) {
  const all = fs
    .readdirSync(dir)
    .filter((name) => name.startsWith('ensure_') && name.endsWith('.js') && !SKIP_AUTO_DISCOVERY.has(name));

  const set = new Set(all);
  const ordered = [];

  for (const name of ORDERED_PREFIX) {
    if (set.has(name)) {
      ordered.push(name);
      set.delete(name);
    }
  }

  const extras = [...set]
    .filter((name) => !ALWAYS_LAST.includes(name))
    .sort();
  ordered.push(...extras);

  for (const name of ALWAYS_LAST) {
    if (set.has(name)) ordered.push(name);
  }

  return ordered;
}

/**
 * Runs every additive ensure_*.js migration that exports a primary ensure*() function.
 * Safe and idempotent: never mutates or deletes business rows.
 * Already-ensured modules in the same process are no-ops unless force=true.
 */
async function runAllEnsureMigrations(prisma = defaultPrisma, { force = false } = {}) {
  const files = discoverEnsureMigrationFiles();
  const results = [];
  const errors = [];

  for (const fileName of files) {
    const fullPath = path.join(MIGRATIONS_DIR, fileName);
    let mod;
    try {
      mod = require(fullPath);
    } catch (err) {
      errors.push({ file: fileName, message: err.message });
      console.warn(`[runAllEnsureMigrations] Failed to load ${fileName}:`, err.message);
      continue;
    }

    const fnName = Object.keys(mod || {}).find(
      (k) => k.startsWith('ensure') && typeof mod[k] === 'function'
    );
    if (!fnName) {
      continue;
    }

    try {
      const res = await mod[fnName](prisma, force);
      const errList = Array.isArray(res?.errors) ? res.errors : [];
      results.push({ file: fileName, fn: fnName, applied: res?.applied ?? 0, errors: errList.length });
      if (errList.length > 0) {
        errors.push(...errList.map((e) => ({ file: fileName, message: e.message || String(e) })));
      }
    } catch (err) {
      results.push({ file: fileName, fn: fnName, applied: 0, errors: 1 });
      errors.push({ file: fileName, message: err.message });
      console.warn(`[runAllEnsureMigrations] ${fileName}.${fnName} warning:`, err.message);
    }
  }

  return { files, results, errors };
}

if (require.main === module) {
  runAllEnsureMigrations(defaultPrisma, { force: true })
    .then(async (summary) => {
      console.log('=== All Additive Ensure Migrations Summary ===');
      for (const r of summary.results) {
        console.log(`  - ${r.file} (${r.fn}): applied=${r.applied}, warnings=${r.errors}`);
      }
      await defaultPrisma.$disconnect();
      if (summary.errors.length > 0) {
        console.error('Migration warnings/errors:', summary.errors);
        process.exit(1);
      }
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('runAllEnsureMigrations fatal error:', err);
      await defaultPrisma.$disconnect();
      process.exit(1);
    });
}

module.exports = {
  discoverEnsureMigrationFiles,
  runAllEnsureMigrations,
};
