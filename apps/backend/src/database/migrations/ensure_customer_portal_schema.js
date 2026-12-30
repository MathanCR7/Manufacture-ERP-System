const defaultPrisma = require('../prisma');

let isEnsured = false;
let orderSourceEnsured = false;
let sampleOrderEnsured = false;

/**
 * Lightweight, fast check that guarantees customer_orders.order_source exists
 * before any Prisma CustomerOrder query runs.
 */
async function ensureCustomerOrderSourceColumn(prisma = defaultPrisma, force = false) {
  if (orderSourceEnsured && !force) return true;
  try {
    const existing = await prisma.$queryRawUnsafe(`
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'customer_orders' AND column_name = 'order_source'
      LIMIT 1
    `).catch(() => []);
    if (Array.isArray(existing) && existing.length > 0) {
      orderSourceEnsured = true;
      return true;
    }
    await prisma.$executeRawUnsafe(`ALTER TABLE "customer_orders" ADD COLUMN IF NOT EXISTS "order_source" TEXT DEFAULT 'INTERNAL';`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "customer_orders_order_source_idx" ON "customer_orders"("order_source");`).catch(() => {});
    orderSourceEnsured = true;
    return true;
  } catch (err) {
    console.warn('[ensureCustomerOrderSourceColumn] Warning:', err?.message || err);
    return false;
  }
}

async function ensureCustomerOrderSampleColumn(prisma = defaultPrisma, force = false) {
  if (sampleOrderEnsured && !force) return true;
  try {
    const existing = await prisma.$queryRawUnsafe(`
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'customer_orders' AND column_name = 'is_sample'
      LIMIT 1
    `).catch(() => []);
    if (Array.isArray(existing) && existing.length > 0) {
      sampleOrderEnsured = true;
      return true;
    }
    await prisma.$executeRawUnsafe(`ALTER TABLE "customer_orders" ADD COLUMN IF NOT EXISTS "is_sample" BOOLEAN NOT NULL DEFAULT false;`);
    await prisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "customer_orders_is_sample_idx" ON "customer_orders"("is_sample");`).catch(() => {});
    sampleOrderEnsured = true;
    return true;
  } catch (err) {
    console.warn('[ensureCustomerOrderSampleColumn] Warning:', err?.message || err);
    return false;
  }
}

/**
 * Safely ensures all additive Customer Portal tables, columns, and indexes exist.
 * Strictly idempotent & non-destructive (CREATE TABLE IF NOT EXISTS / ADD COLUMN IF NOT EXISTS).
 */
async function ensureCustomerPortalSchema(prisma = defaultPrisma, force = false) {
  if (isEnsured && !force) return { applied: 0, errors: [] };

  const statements = [
    // 1. Tag customer-portal orders & sample orders cleanly on customer_orders
    `ALTER TABLE "customer_orders" ADD COLUMN IF NOT EXISTS "order_source" TEXT DEFAULT 'INTERNAL';`,
    `CREATE INDEX IF NOT EXISTS "customer_orders_order_source_idx" ON "customer_orders"("order_source");`,
    `ALTER TABLE "customer_orders" ADD COLUMN IF NOT EXISTS "is_sample" BOOLEAN NOT NULL DEFAULT false;`,
    `CREATE INDEX IF NOT EXISTS "customer_orders_is_sample_idx" ON "customer_orders"("is_sample");`,

    // 2. Customer Portal Credentials & Shareable Auto-Generated Access Token Table
    `CREATE TABLE IF NOT EXISTS "customer_portal_accounts" (
      "id" TEXT NOT NULL,
      "customer_id" TEXT NOT NULL,
      "username" TEXT NOT NULL,
      "password_hash" TEXT NOT NULL,
      "portal_token" TEXT NOT NULL,
      "is_active" BOOLEAN NOT NULL DEFAULT true,
      "last_login_at" TIMESTAMP(3),
      "created_by" TEXT,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "customer_portal_accounts_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "customer_portal_accounts_customer_id_key" UNIQUE ("customer_id"),
      CONSTRAINT "customer_portal_accounts_username_key" UNIQUE ("username"),
      CONSTRAINT "customer_portal_accounts_portal_token_key" UNIQUE ("portal_token"),
      CONSTRAINT "customer_portal_accounts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );`,

    // 3. Customer Portal Order -> Quotation -> Customer Acceptance -> Sales Order -> Payment -> Invoice Table
    `CREATE TABLE IF NOT EXISTS "customer_portal_orders" (
      "id" TEXT NOT NULL,
      "order_number" TEXT NOT NULL,
      "customer_id" TEXT NOT NULL,
      "portal_account_id" TEXT,
      "status" TEXT NOT NULL DEFAULT 'REQUESTED',
      "erp_quotation_id" TEXT,
      "erp_sales_order_id" TEXT,
      "erp_invoice_id" TEXT,
      "subtotal" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "discount_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "gst_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "cgst_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "sgst_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "igst_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "packing_charges" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "packing_gst_rate" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "delivery_charges" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "delivery_gst_rate" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "other_charges" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "is_inter_state" BOOLEAN NOT NULL DEFAULT false,
      "round_off" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "grand_total" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "payment_status" TEXT NOT NULL DEFAULT 'UNPAID',
      "paid_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "payment_method" TEXT,
      "payment_channel" TEXT,
      "cashfree_order_id" TEXT,
      "cashfree_payment_session_id" TEXT,
      "cashfree_payment_id" TEXT,
      "payment_reference" TEXT,
      "paid_at" TIMESTAMP(3),
      "payment_meta" JSONB,
      "delivery_address" TEXT,
      "customer_note" TEXT,
      "admin_quotation_note" TEXT,
      "quotation_sent_at" TIMESTAMP(3),
      "quotation_accepted_at" TIMESTAMP(3),
      "sales_order_raised_at" TIMESTAMP(3),
      "delivered_at" TIMESTAMP(3),
      "invoiced_at" TIMESTAMP(3),
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "customer_portal_orders_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "customer_portal_orders_order_number_key" UNIQUE ("order_number"),
      CONSTRAINT "customer_portal_orders_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
      CONSTRAINT "customer_portal_orders_portal_account_id_fkey" FOREIGN KEY ("portal_account_id") REFERENCES "customer_portal_accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE
    );`,
    `CREATE INDEX IF NOT EXISTS "customer_portal_orders_customer_id_idx" ON "customer_portal_orders"("customer_id");`,
    `CREATE INDEX IF NOT EXISTS "customer_portal_orders_status_idx" ON "customer_portal_orders"("status");`,
    `CREATE INDEX IF NOT EXISTS "customer_portal_orders_payment_status_idx" ON "customer_portal_orders"("payment_status");`,

    // 3b. Additive B2B Storefront -> ERP Quote -> Sales Order -> Delivery/Lot columns
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "order_type" TEXT NOT NULL DEFAULT 'ORDER';`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "requested_delivery_date" TIMESTAMP(3);`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "expected_delivery_date" TIMESTAMP(3);`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "delivery_mode" TEXT;`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "bill_to_address" TEXT;`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "transporter_name" TEXT;`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "vehicle_no" TEXT;`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "lr_no" TEXT;`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "eway_bill_no" TEXT;`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "allocated_lot_no" TEXT;`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "stock_check_meta" JSONB;`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "order_received_at" TIMESTAMP(3);`,
    `ALTER TABLE "customer_portal_orders" ADD COLUMN IF NOT EXISTS "out_for_delivery_at" TIMESTAMP(3);`,

    // 4. Customer Portal Order Items Table
    `CREATE TABLE IF NOT EXISTS "customer_portal_order_items" (
      "id" TEXT NOT NULL,
      "portal_order_id" TEXT NOT NULL,
      "product_id" TEXT NOT NULL,
      "product_code" TEXT,
      "product_name" TEXT NOT NULL,
      "sku" TEXT,
      "hsn_code" TEXT,
      "uom_name" TEXT,
      "image_url" TEXT,
      "quantity" DECIMAL(65,30) NOT NULL,
      "unit_price" DECIMAL(65,30) NOT NULL,
      "discount_percent" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "gst_rate" DECIMAL(65,30) NOT NULL DEFAULT 18,
      "taxable_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "gst_amount" DECIMAL(65,30) NOT NULL DEFAULT 0,
      "line_total" DECIMAL(65,30) NOT NULL DEFAULT 0,
      CONSTRAINT "customer_portal_order_items_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "customer_portal_order_items_portal_order_id_fkey" FOREIGN KEY ("portal_order_id") REFERENCES "customer_portal_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "customer_portal_order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE
    );`,
    `CREATE INDEX IF NOT EXISTS "customer_portal_order_items_order_idx" ON "customer_portal_order_items"("portal_order_id");`,
    `CREATE INDEX IF NOT EXISTS "customer_portal_order_items_product_idx" ON "customer_portal_order_items"("product_id");`,

    // 5. Customer Product Ratings Table (for Top Rated filter/sorting in Portal Storefront)
    `CREATE TABLE IF NOT EXISTS "customer_product_ratings" (
      "id" TEXT NOT NULL,
      "product_id" TEXT NOT NULL,
      "customer_id" TEXT NOT NULL,
      "rating" INTEGER NOT NULL DEFAULT 5,
      "review" TEXT,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "customer_product_ratings_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "customer_product_ratings_product_customer_key" UNIQUE ("product_id", "customer_id"),
      CONSTRAINT "customer_product_ratings_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "customer_product_ratings_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );`,
    `CREATE INDEX IF NOT EXISTS "customer_product_ratings_product_idx" ON "customer_product_ratings"("product_id");`,

    // 6. Per-User Customer Portal Wishlist / Heart Table (isolated by portal_account_id)
    `CREATE TABLE IF NOT EXISTS "customer_portal_wishlist" (
      "id" TEXT NOT NULL,
      "portal_account_id" TEXT NOT NULL,
      "customer_id" TEXT NOT NULL,
      "product_id" TEXT NOT NULL,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "customer_portal_wishlist_pkey" PRIMARY KEY ("id"),
      CONSTRAINT "customer_portal_wishlist_account_product_key" UNIQUE ("portal_account_id", "product_id"),
      CONSTRAINT "customer_portal_wishlist_account_fkey" FOREIGN KEY ("portal_account_id") REFERENCES "customer_portal_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "customer_portal_wishlist_customer_fkey" FOREIGN KEY ("customer_id") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE,
      CONSTRAINT "customer_portal_wishlist_product_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE
    );`,
    `CREATE INDEX IF NOT EXISTS "customer_portal_wishlist_account_idx" ON "customer_portal_wishlist"("portal_account_id");`,
    `CREATE INDEX IF NOT EXISTS "customer_portal_wishlist_product_idx" ON "customer_portal_wishlist"("product_id");`,

    // 7. Product Minimum Order Quantity (MOQ) for B2B Customer Storefront
    `ALTER TABLE "products" ADD COLUMN IF NOT EXISTS "minimum_order_qty" DECIMAL(65,30) NOT NULL DEFAULT 1;`,

    // 8. Admin-viewable encrypted portal password & per-customer allowed payment modes
    `ALTER TABLE "customer_portal_accounts" ADD COLUMN IF NOT EXISTS "password_encrypted" TEXT;`,
    `ALTER TABLE "customer_portal_accounts" ADD COLUMN IF NOT EXISTS "allowed_payment_modes" JSONB NOT NULL DEFAULT '["CASHFREE_ONLINE","COD","BANK_TRANSFER"]'::jsonb;`
  ];

  let applied = 0;
  const errors = [];

  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
      applied += 1;
    } catch (err) {
      errors.push({ sql, message: err.message });
      console.warn('[ensureCustomerPortalSchema] Warning:', err.message);
    }
  }

  if (errors.length === 0) {
    isEnsured = true;
    orderSourceEnsured = true;
    sampleOrderEnsured = true;
  }

  return { applied, errors };
}

if (require.main === module) {
  ensureCustomerPortalSchema(defaultPrisma, true)
    .then(async (res) => {
      console.log(`Customer Portal schema ensured (${res.applied} statements, ${res.errors.length} warnings).`);
      await defaultPrisma.$disconnect();
      if (res.errors.length > 0) process.exit(1);
    })
    .catch(async (err) => {
      console.error('Customer Portal schema migration failed:', err);
      await defaultPrisma.$disconnect();
      process.exit(1);
    });
}

module.exports = { ensureCustomerPortalSchema, ensureCustomerOrderSourceColumn, ensureCustomerOrderSampleColumn };
