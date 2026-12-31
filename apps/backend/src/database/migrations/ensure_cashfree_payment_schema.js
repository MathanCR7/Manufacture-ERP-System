const defaultPrisma = require('../prisma');

let isEnsured = false;

const REQUIRED_ORDER_COLUMNS = [
  { name: 'payment_mode_selection', ddl: `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "payment_mode_selection" TEXT;` },
  { name: 'payment_locked', ddl: `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "payment_locked" BOOLEAN NOT NULL DEFAULT false;` }
];

const CREATE_PAYMENTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS "customer_portal_payments" (
  "id" TEXT NOT NULL,
  "portal_order_id" TEXT NOT NULL,
  "order_number" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "erp_sales_order_id" TEXT,
  "erp_invoice_id" TEXT,
  "gateway" TEXT NOT NULL DEFAULT 'CASHFREE',
  "gateway_env" TEXT,
  "cashfree_order_id" TEXT,
  "cf_order_id" TEXT,
  "payment_session_id" TEXT,
  "cf_payment_id" TEXT,
  "bank_reference" TEXT,
  "payment_group" TEXT,
  "payment_method" TEXT,
  "method_summary" TEXT,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "expected_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "paid_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "convenience_fee" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "gateway_fee" DECIMAL(65,30),
  "gateway_tax" DECIMAL(65,30),
  "net_settlement_amount" DECIMAL(65,30),
  "settlement_utr" TEXT,
  "settlement_status" TEXT,
  "status" TEXT NOT NULL DEFAULT 'INITIATED',
  "webhook_verified" BOOLEAN NOT NULL DEFAULT false,
  "webhook_event_id" TEXT,
  "failure_code" TEXT,
  "failure_reason" TEXT,
  "customer_name" TEXT,
  "customer_email" TEXT,
  "customer_phone" TEXT,
  "verified_by" TEXT,
  "verified_by_name" TEXT,
  "verified_at" TIMESTAMP(3),
  "paid_at" TIMESTAMP(3),
  "ip_address" TEXT,
  "user_agent" TEXT,
  "raw_gateway_payload" JSONB,
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_portal_payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_portal_payments_cashfree_order_id_key" UNIQUE ("cashfree_order_id"),
  CONSTRAINT "customer_portal_payments_cf_payment_id_key" UNIQUE ("cf_payment_id"),
  CONSTRAINT "customer_portal_payments_portal_order_id_fkey" FOREIGN KEY ("portal_order_id") REFERENCES "customer_portal_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
`;

const CREATE_PAYMENT_EVENTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS "customer_portal_payment_events" (
  "id" TEXT NOT NULL,
  "portal_order_id" TEXT NOT NULL,
  "payment_id" TEXT,
  "order_number" TEXT,
  "event_type" TEXT NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'SYSTEM',
  "previous_status" TEXT,
  "next_status" TEXT,
  "amount" DECIMAL(65,30),
  "actor_id" TEXT,
  "actor_name" TEXT,
  "ip_address" TEXT,
  "user_agent" TEXT,
  "reference" TEXT,
  "message" TEXT,
  "metadata" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_portal_payment_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_portal_payment_events_portal_order_id_fkey" FOREIGN KEY ("portal_order_id") REFERENCES "customer_portal_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "customer_portal_payment_events_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "customer_portal_payments"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
`;

const CREATE_CHECKOUT_INTENTS_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS "customer_portal_checkout_intents" (
  "id" TEXT NOT NULL,
  "customer_id" TEXT NOT NULL,
  "portal_account_id" TEXT NOT NULL,
  "cashfree_order_id" TEXT NOT NULL,
  "cf_order_id" TEXT,
  "payment_session_id" TEXT,
  "cf_payment_id" TEXT,
  "bank_reference" TEXT,
  "gateway_env" TEXT,
  "preferred_channel" TEXT DEFAULT 'UPI',
  "payment_group" TEXT,
  "payment_method" TEXT,
  "method_summary" TEXT,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "subtotal" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "discount_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "gst_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "cgst_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "sgst_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "igst_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "packing_charges" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "packing_gst_rate" DECIMAL(65,30) NOT NULL DEFAULT 18,
  "round_off" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "grand_total" DECIMAL(65,30) NOT NULL DEFAULT 0,
  "is_inter_state" BOOLEAN NOT NULL DEFAULT false,
  "delivery_address" TEXT,
  "bill_to_address" TEXT,
  "requested_delivery_date" TIMESTAMP(3),
  "delivery_mode" TEXT,
  "customer_note" TEXT,
  "items_json" JSONB NOT NULL,
  "stock_check_meta" JSONB,
  "status" TEXT NOT NULL DEFAULT 'INITIATED',
  "failure_code" TEXT,
  "failure_reason" TEXT,
  "portal_order_id" TEXT,
  "order_number" TEXT,
  "webhook_verified" BOOLEAN NOT NULL DEFAULT false,
  "webhook_event_id" TEXT,
  "gateway_fee" DECIMAL(65,30),
  "gateway_tax" DECIMAL(65,30),
  "net_settlement_amount" DECIMAL(65,30),
  "paid_at" TIMESTAMP(3),
  "ip_address" TEXT,
  "user_agent" TEXT,
  "raw_gateway_payload" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "customer_portal_checkout_intents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "customer_portal_checkout_intents_cashfree_order_id_key" UNIQUE ("cashfree_order_id"),
  CONSTRAINT "customer_portal_checkout_intents_cf_payment_id_key" UNIQUE ("cf_payment_id"),
  CONSTRAINT "customer_portal_checkout_intents_portal_order_id_key" UNIQUE ("portal_order_id")
);
`;

const INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS "customer_portal_payments_portal_order_id_idx" ON "customer_portal_payments"("portal_order_id");`,
  `CREATE INDEX IF NOT EXISTS "customer_portal_payments_customer_id_idx" ON "customer_portal_payments"("customer_id");`,
  `CREATE INDEX IF NOT EXISTS "customer_portal_payments_order_number_idx" ON "customer_portal_payments"("order_number");`,
  `CREATE INDEX IF NOT EXISTS "customer_portal_payments_status_idx" ON "customer_portal_payments"("status");`,
  `CREATE INDEX IF NOT EXISTS "customer_portal_payments_bank_reference_idx" ON "customer_portal_payments"("bank_reference");`,
  `CREATE INDEX IF NOT EXISTS "customer_portal_payment_events_portal_order_id_created_at_idx" ON "customer_portal_payment_events"("portal_order_id", "created_at");`,
  `CREATE INDEX IF NOT EXISTS "customer_portal_payment_events_payment_id_idx" ON "customer_portal_payment_events"("payment_id");`,
  `CREATE INDEX IF NOT EXISTS "customer_portal_payment_events_event_type_idx" ON "customer_portal_payment_events"("event_type");`,
  `CREATE INDEX IF NOT EXISTS "customer_portal_checkout_intents_customer_id_idx" ON "customer_portal_checkout_intents"("customer_id");`,
  `CREATE INDEX IF NOT EXISTS "customer_portal_checkout_intents_portal_account_id_idx" ON "customer_portal_checkout_intents"("portal_account_id");`,
  `CREATE INDEX IF NOT EXISTS "customer_portal_checkout_intents_status_idx" ON "customer_portal_checkout_intents"("status");`,
  `CREATE INDEX IF NOT EXISTS "customer_portal_checkout_intents_created_at_idx" ON "customer_portal_checkout_intents"("created_at");`
];

/**
 * Safely ensures Cashfree payment tracking & immutable audit log schema exists.
 * Pre-checks information_schema so non-owner DB roles never trigger PostgreSQL 42501 errors.
 */
async function ensureCashfreePaymentSchema(prisma = defaultPrisma, force = false) {
  if (isEnsured && !force) return true;
  if (!prisma || typeof prisma.$queryRawUnsafe !== 'function' || typeof prisma.$executeRawUnsafe !== 'function') {
    return false;
  }

  try {
    const existingCols = await prisma.$queryRawUnsafe(`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name IN ('customer_portal_orders', 'customer_portal_payments', 'customer_portal_payment_events', 'customer_portal_checkout_intents')
    `).catch(() => []);

    const byTable = new Map();
    if (Array.isArray(existingCols)) {
      for (const row of existingCols) {
        if (!byTable.has(row.table_name)) byTable.set(row.table_name, new Set());
        byTable.get(row.table_name).add(row.column_name);
      }
    }

    const orderCols = byTable.get('customer_portal_orders') || new Set();
    const hasPaymentsTable = byTable.has('customer_portal_payments');
    const hasEventsTable = byTable.has('customer_portal_payment_events');
    const hasIntentsTable = byTable.has('customer_portal_checkout_intents');
    const allOrderColsPresent = REQUIRED_ORDER_COLUMNS.every((c) => orderCols.has(c.name));

    if (allOrderColsPresent && hasPaymentsTable && hasEventsTable && hasIntentsTable) {
      isEnsured = true;
      return true;
    }

    for (const col of REQUIRED_ORDER_COLUMNS) {
      if (!orderCols.has(col.name)) {
        await prisma.$executeRawUnsafe(col.ddl);
      }
    }

    if (!hasPaymentsTable) {
      await prisma.$executeRawUnsafe(CREATE_PAYMENTS_TABLE_SQL);
    }
    if (!hasEventsTable) {
      await prisma.$executeRawUnsafe(CREATE_PAYMENT_EVENTS_TABLE_SQL);
    }
    if (!hasIntentsTable) {
      await prisma.$executeRawUnsafe(CREATE_CHECKOUT_INTENTS_TABLE_SQL);
    }

    for (const idxSql of INDEX_STATEMENTS) {
      await prisma.$executeRawUnsafe(idxSql).catch(() => {});
    }

    // Backfill payment_locked=true for already-PAID orders safely
    await prisma.$executeRawUnsafe(`
      UPDATE "customer_portal_orders"
      SET "payment_locked" = true
      WHERE UPPER(COALESCE("payment_status", '')) IN ('PAID', 'SUCCESS')
        AND "payment_locked" = false;
    `).catch(() => {});

    isEnsured = true;
    return true;
  } catch (err) {
    const code = err?.code || err?.meta?.code || '';
    const msg = String(err?.message || err || '');
    if (code === '42501' || msg.includes('42501') || msg.toLowerCase().includes('must be owner')) {
      isEnsured = true;
      return false;
    }
    console.warn('[ensureCashfreePaymentSchema] Warning:', msg);
    return false;
  }
}

module.exports = { ensureCashfreePaymentSchema };
