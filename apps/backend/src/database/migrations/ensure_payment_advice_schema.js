const defaultPrisma = require('../prisma');

let isEnsured = false;

let ensurePromise = null;

/**
 * Ensures Payment Advice & Receipt Advice tables and indexes exist in PostgreSQL,
 * aligned 1:1 with Prisma models (PaymentAdvice, PaymentAdviceAllocation,
 * PaymentAdviceAdvance, PaymentAdviceSeries). Idempotent and non-destructive.
 */
async function ensurePaymentAdviceSchema(prisma = defaultPrisma, force = false) {
  if (!prisma || typeof prisma.$executeRawUnsafe !== 'function') {
    return { applied: 0, errors: [] };
  }
  if (isEnsured && !force) return { applied: 0, errors: [] };
  if (ensurePromise && !force) return ensurePromise;

  ensurePromise = (async () => {

  const statements = [
    `CREATE TABLE IF NOT EXISTS payment_advices (
      id TEXT PRIMARY KEY,
      advice_no TEXT NOT NULL UNIQUE,
      voucher_no TEXT NOT NULL,
      series_code TEXT NOT NULL DEFAULT 'PA',
      financial_year TEXT NOT NULL,
      fy_digits TEXT NOT NULL,
      running_seq INT NOT NULL,
      advice_date DATE NOT NULL,
      party_id TEXT NOT NULL,
      party_type TEXT NOT NULL,
      supplier_id TEXT,
      customer_id TEXT,
      party_name TEXT NOT NULL,
      party_email TEXT,
      party_phone TEXT,
      party_gstin TEXT,
      party_pan TEXT,
      party_address TEXT,
      direction TEXT NOT NULL,
      purpose TEXT NOT NULL,
      advice_title TEXT NOT NULL,
      debit_account TEXT NOT NULL,
      credit_account TEXT NOT NULL,
      payment_mode TEXT NOT NULL DEFAULT 'NEFT',
      bank_account_id BIGINT,
      bank_account_name TEXT,
      reference_no TEXT,
      gross_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      taxable_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      gst_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00,
      gst_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      advance_adjusted DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      tds_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      net_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      unallocated_advance DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      narration TEXT,
      internal_notes TEXT,
      customer_ref_advice_no TEXT,
      customer_advice_file_url TEXT,
      customer_advice_file_name TEXT,
      status TEXT NOT NULL DEFAULT 'ISSUED',
      sync_to_ledger BOOLEAN NOT NULL DEFAULT true,
      linked_payment_id BIGINT,
      duplicate_of_id TEXT,
      print_count INT NOT NULL DEFAULT 0,
      sent_via TEXT,
      sent_status TEXT NOT NULL DEFAULT 'NOT_SENT',
      last_email_to TEXT,
      last_sent_at TIMESTAMPTZ,
      acknowledged_at TIMESTAMPTZ,
      is_deleted BOOLEAN NOT NULL DEFAULT false,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_pa_fy_seq ON payment_advices (fy_digits, running_seq);`,
    `CREATE INDEX IF NOT EXISTS idx_pa_party_date ON payment_advices (party_id, advice_date DESC);`,
    `CREATE INDEX IF NOT EXISTS idx_pa_type_status ON payment_advices (party_type, status);`,

    `CREATE TABLE IF NOT EXISTS payment_advice_allocations (
      id TEXT PRIMARY KEY,
      advice_id TEXT NOT NULL REFERENCES payment_advices(id) ON DELETE CASCADE,
      doc_type TEXT NOT NULL,
      doc_id TEXT,
      doc_no TEXT NOT NULL,
      doc_date TEXT,
      details TEXT,
      doc_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      pending_before DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      allocated_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      is_deduction BOOLEAN NOT NULL DEFAULT false,
      sort_order INT NOT NULL DEFAULT 0
    );`,
    `CREATE INDEX IF NOT EXISTS idx_paa_advice ON payment_advice_allocations (advice_id);`,
    `CREATE INDEX IF NOT EXISTS idx_paa_doc ON payment_advice_allocations (doc_type, doc_id);`,

    `CREATE TABLE IF NOT EXISTS payment_advice_advances (
      id TEXT PRIMARY KEY,
      advice_id TEXT NOT NULL REFERENCES payment_advices(id) ON DELETE CASCADE,
      party_id TEXT NOT NULL,
      party_type TEXT NOT NULL,
      advice_no TEXT NOT NULL,
      voucher_no TEXT NOT NULL,
      advance_date DATE NOT NULL,
      advance_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      adjusted_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      balance_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00,
      status TEXT NOT NULL DEFAULT 'OPEN',
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_pa_adv_party_status ON payment_advice_advances (party_id, status);`,

    `CREATE TABLE IF NOT EXISTS payment_advice_series (
      id TEXT PRIMARY KEY,
      fy_digits TEXT NOT NULL UNIQUE,
      financial_year TEXT NOT NULL,
      last_advice_seq INT NOT NULL DEFAULT 0,
      last_pv_seq INT NOT NULL DEFAULT 0,
      last_rv_seq INT NOT NULL DEFAULT 0,
      last_jv_seq INT NOT NULL DEFAULT 0,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );`,
    `ALTER TABLE payment_advices ADD COLUMN IF NOT EXISTS taxable_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00;`,
    `ALTER TABLE payment_advices ADD COLUMN IF NOT EXISTS gst_rate DECIMAL(5,2) NOT NULL DEFAULT 0.00;`,
    `ALTER TABLE payment_advices ADD COLUMN IF NOT EXISTS gst_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00;`,
    `ALTER TABLE payment_advices ADD COLUMN IF NOT EXISTS customer_advice_file_url TEXT;`,
    `ALTER TABLE payment_advices ADD COLUMN IF NOT EXISTS customer_advice_file_name TEXT;`,
  ];

  let applied = 0;
  const errors = [];
  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
      applied += 1;
    } catch (err) {
      errors.push({ sql, message: err.message });
      console.warn('[ensurePaymentAdviceSchema] Warning:', err.message);
    }
  }

  if (errors.length === 0) isEnsured = true;
  ensurePromise = null;
  return { applied, errors };
  })();

  return ensurePromise;
}

if (require.main === module) {
  ensurePaymentAdviceSchema(defaultPrisma, true)
    .then((r) => {
      console.log('Payment Advice schema applied:', r);
      process.exit(r.errors.length > 0 ? 1 : 0);
    })
    .catch((e) => {
      console.error(e);
      process.exit(1);
    });
}

module.exports = { ensurePaymentAdviceSchema };
