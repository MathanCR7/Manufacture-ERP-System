const { env, validateRuntimeEnv } = require('./config/env');
const prisma = require('./lib/prisma');
const app = require('./app');
const { startAutoInvoiceScheduler, stopAutoInvoiceScheduler } = require('./services/scheduler');

let server;

async function start() {
  validateRuntimeEnv();
  await prisma.$connect();
  console.log('✅ Connected to central PostgreSQL database');

  server = app.listen(env.PORT, () => {
    console.log(`🚀 ERP Billing Portal API running on http://localhost:${env.PORT} (${env.NODE_ENV})`);
    if (!env.SMTP_PASS && !env.IS_PRODUCTION) {
      console.log('ℹ️  SMTP_PASS is empty — OTP codes will be printed in this terminal (dev mode only).');
    }
    startAutoInvoiceScheduler();
  });
}

async function shutdown(signal) {
  console.log(`\n${signal} received — shutting down gracefully...`);
  stopAutoInvoiceScheduler();
  if (server) {
    server.close(async () => {
      await prisma.$disconnect();
      process.exit(0);
    });
  } else {
    await prisma.$disconnect();
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

start().catch(async (err) => {
  console.error('❌ Failed to start server:', err.message);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
