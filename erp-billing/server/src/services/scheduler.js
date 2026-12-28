const { env } = require('../config/env');
const { generateDueInvoices } = require('./invoiceService');

let timer = null;

function startAutoInvoiceScheduler() {
  if (!env.AUTO_INVOICE) {
    console.log('ℹ️  AUTO_INVOICE is false — automatic hourly invoice generation is disabled.');
    return;
  }

  const intervalMs = Math.max(60000, env.AUTO_INVOICE_INTERVAL_MS || 3600000);
  console.log(`⏰ AUTO_INVOICE enabled — checking for due invoices every ${Math.round(intervalMs / 60000)} minute(s).`);

  const runCheck = async () => {
    try {
      const result = await generateDueInvoices();
      if (result.generated.length > 0 || result.errors.length > 0) {
        console.log(
          `[AUTO_INVOICE] Checked ${result.checked}, generated ${result.generated.length}, skipped ${result.skipped.length}, errors ${result.errors.length}`
        );
      }
    } catch (err) {
      console.error('[AUTO_INVOICE] Failed:', err.message);
    }
  };

  // Run once shortly after startup, then on interval.
  setTimeout(runCheck, 15000).unref();
  timer = setInterval(runCheck, intervalMs);
  timer.unref();
}

function stopAutoInvoiceScheduler() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
}

module.exports = { startAutoInvoiceScheduler, stopAutoInvoiceScheduler };
