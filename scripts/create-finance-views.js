const path = require('path');
require('../apps/backend/node_modules/dotenv').config({ path: path.resolve(__dirname, '../apps/backend/.env') });
const prisma = require('../apps/backend/src/database/prisma');
const { ensureFinanceViews } = require('../apps/backend/src/database/migrations/ensure_finance_views');

async function main() {
  console.log('--- Creating / Updating Finance SQL Views (Tax Invoices & POS Only) ---');
  const res = await ensureFinanceViews(prisma, true);
  if (res.errors.length > 0) {
    throw new Error(res.errors.map((e) => `${e.view}: ${e.message}`).join('; '));
  }
  console.log(`✓ ${res.applied} Finance SQL views created/updated successfully!`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error('Views creation error:', e);
  process.exit(1);
});
