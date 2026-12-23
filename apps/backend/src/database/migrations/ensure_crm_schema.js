const defaultPrisma = require('../prisma');

let isEnsured = false;

const DEFAULT_STAGES = [
  { key: 'Qualification', label: 'Qualification', probability: 10, color: '#64748b', order: 1 },
  { key: 'Feasibility', label: 'Feasibility', probability: 25, color: '#0284c7', order: 2 },
  { key: 'Quotation sent', label: 'Quotation sent', probability: 50, color: '#6366f1', order: 3 },
  { key: 'Negotiation', label: 'Negotiation', probability: 75, color: '#f59e0b', order: 4 },
  { key: 'Won', label: 'Won', probability: 100, color: '#10b981', order: 5 },
  { key: 'Lost', label: 'Lost', probability: 0, color: '#ef4444', order: 6 },
];

const DEFAULT_DROPDOWNS = {
  industries: ['Pumps', 'Valves', 'Automotive', 'Agriculture', 'Food & Dairy', 'Cold Chain', 'Other'],
  sources: ['Trade fair', 'Website', 'Referral', 'Cold call', 'Portal'],
  dropReasons: ['No need', 'Budget', 'No capability', 'Duplicate'],
  lostReasons: ['Price', 'Lead time', 'Quality', 'Cancelled', 'Other'],
  defectTypes: ['Dimension', 'Surface', 'Material', 'Packing', 'Short supply'],
  paymentTerms: ['Advance', '30 days', '45 days', '60 days'],
  activityTypes: ['Call', 'Visit', 'Meeting', 'Email', 'Task'],
};

const DEFAULT_MARGIN_RULES = [
  { minMargin: 18, maxMargin: null, approver: 'None', label: '18% or more — Auto-approved' },
  { minMargin: 12, maxMargin: 18, approver: 'Sales head', label: '12% to below 18% — Sales head approval' },
  { minMargin: null, maxMargin: 12, approver: 'Director', label: 'Below 12% — Director approval' },
];

const DEFAULT_ROLE_MATRIX = [
  { role: 'Sales executive', erpRoles: ['SALES_TEAM'], permissions: { view: true, create: true, edit: true, approve: false, export: true }, scope: 'Own leads, enquiries, quotes, activities' },
  { role: 'Sales head', erpRoles: ['SUPERVISOR'], permissions: { view: true, create: true, edit: true, approve: true, export: true }, scope: 'All sales records, approvals, reports' },
  { role: 'Engineering', erpRoles: ['PRODUCTION_STAFF', 'LAB_ASSISTANT'], permissions: { view: true, create: true, edit: true, approve: true, export: false }, scope: 'Feasibility, costing, samples' },
  { role: 'Planning', erpRoles: ['MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT'], permissions: { view: true, create: true, edit: true, approve: true, export: true }, scope: 'Sales order release, order tracking' },
  { role: 'Quality', erpRoles: ['LAB_ASSISTANT', 'DELIVERY_STAFF'], permissions: { view: true, create: true, edit: true, approve: true, export: true }, scope: 'Complaints and returns' },
  { role: 'Administrator', erpRoles: ['MAIN_MASTER'], permissions: { view: true, create: true, edit: true, approve: true, export: true }, scope: 'Settings and users' },
];

const DEFAULT_ALERTS = {
  followUpDueInApp: true,
  followUpDueEmail: false,
  quoteExpiringDays: 7,
  orderAtRiskDays: 3,
  lateOrderInApp: true,
};

const DEFAULT_TEMPLATES = {
  quoteHeaderTitle: 'QUOTATION',
  quoteFooterNote: 'Subject to standard terms & conditions. GST extra as applicable. Payment against invoice terms.',
  emailSignature: 'Best regards,\nSales & Engineering Team',
};

const DEFAULT_SEQUENCES = [
  ['LD', 'Leads', 1, 4, true],
  ['CNT', 'Contacts', 1, 4, true],
  ['ACC', 'Accounts', 1, 4, true],
  ['CUS', 'Customers', 1, 4, false],
  ['OPP', 'Opportunities', 1, 4, true],
  ['ENQ', 'Enquiries / RFQs', 1, 4, true],
  ['FC', 'Feasibility & Costing', 1, 4, true],
  ['QT', 'Quotations', 1, 4, true],
  ['SMP', 'Samples / Prototypes', 1, 4, true],
  ['SO', 'Sales Orders', 1, 4, true],
  ['ACT', 'Activities', 1, 4, true],
  ['TSK', 'Tasks', 1, 4, true],
  ['MTG', 'Meetings', 1, 4, true],
  ['CAL', 'Calls', 1, 4, true],
  ['CMP', 'Complaints & Returns', 1, 4, true],
  ['CMPN', 'Campaigns', 1, 4, true],
];

/**
 * Safely creates all additive CRM module tables (prefixed `crm_`) and seeds
 * configuration defaults (sequences & settings) without touching any existing ERP table or data.
 * Fully idempotent and non-destructive.
 */
async function ensureCrmSchema(prisma = defaultPrisma, force = false) {
  if (isEnsured && !force) return { applied: 0, errors: [] };

  const statements = [
    `CREATE TABLE IF NOT EXISTS crm_sequences (
      prefix TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      next_num INTEGER NOT NULL DEFAULT 1,
      padding INTEGER NOT NULL DEFAULT 4,
      yearly_reset BOOLEAN NOT NULL DEFAULT true,
      last_year INTEGER NOT NULL DEFAULT (
        (CASE
          WHEN EXTRACT(MONTH FROM NOW() AT TIME ZONE 'Asia/Kolkata')::int >= 4
            THEN ((EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Asia/Kolkata')::int % 100) * 100
                  + ((EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Asia/Kolkata')::int + 1) % 100))
          ELSE (((EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Asia/Kolkata')::int - 1) % 100) * 100
                + (EXTRACT(YEAR FROM NOW() AT TIME ZONE 'Asia/Kolkata')::int % 100))
        END) * 100 + EXTRACT(MONTH FROM NOW() AT TIME ZONE 'Asia/Kolkata')::int
      ),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,

    `CREATE TABLE IF NOT EXISTS crm_settings (
      key TEXT PRIMARY KEY,
      value_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,

    `CREATE TABLE IF NOT EXISTS crm_audit_logs (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      action TEXT NOT NULL,
      summary TEXT,
      before_json JSONB,
      after_json JSONB,
      user_id TEXT,
      user_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_audit_entity ON crm_audit_logs(entity_type, entity_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_audit_created ON crm_audit_logs(created_at DESC);`,

    `CREATE TABLE IF NOT EXISTS crm_price_lists (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      financial_year TEXT NOT NULL DEFAULT 'FY 2026-27',
      valid_from DATE,
      valid_to DATE,
      is_default BOOLEAN NOT NULL DEFAULT false,
      items JSONB NOT NULL DEFAULT '[]'::jsonb,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,

    `CREATE TABLE IF NOT EXISTS crm_customer_profiles (
      customer_id TEXT PRIMARY KEY,
      customer_code TEXT UNIQUE,
      pan TEXT,
      payment_terms TEXT DEFAULT '30 days',
      crm_status TEXT NOT NULL DEFAULT 'Active',
      price_list_id TEXT,
      region TEXT,
      industry TEXT,
      owner_id TEXT,
      notes TEXT,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,

    `CREATE TABLE IF NOT EXISTS crm_contacts (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      name TEXT NOT NULL,
      role TEXT,
      phone TEXT,
      email TEXT,
      is_primary BOOLEAN NOT NULL DEFAULT false,
      notes TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_contacts_cust ON crm_contacts(customer_id);`,

    `CREATE TABLE IF NOT EXISTS crm_addresses (
      id TEXT PRIMARY KEY,
      customer_id TEXT NOT NULL,
      plant_name TEXT NOT NULL,
      address_type TEXT NOT NULL DEFAULT 'Ship-to',
      address_line_1 TEXT,
      address_line_2 TEXT,
      address_line_3 TEXT,
      city TEXT,
      state TEXT,
      state_code TEXT,
      gstin TEXT,
      is_default BOOLEAN NOT NULL DEFAULT false,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_addresses_cust ON crm_addresses(customer_id);`,

    `CREATE TABLE IF NOT EXISTS crm_leads (
      id TEXT PRIMARY KEY,
      lead_no TEXT UNIQUE NOT NULL,
      company_name TEXT NOT NULL,
      contact_person TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      city TEXT,
      state TEXT,
      industry TEXT NOT NULL DEFAULT 'Other',
      source TEXT NOT NULL DEFAULT 'Website',
      product_interest TEXT,
      owner_id TEXT,
      status TEXT NOT NULL DEFAULT 'New',
      next_follow_up DATE,
      drop_reason TEXT,
      converted_customer_id TEXT,
      converted_opportunity_id TEXT,
      converted_at TIMESTAMPTZ,
      notes TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_leads_status ON crm_leads(status);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_leads_owner ON crm_leads(owner_id);`,

    `CREATE TABLE IF NOT EXISTS crm_opportunities (
      id TEXT PRIMARY KEY,
      opp_no TEXT UNIQUE NOT NULL,
      customer_id TEXT NOT NULL,
      lead_id TEXT,
      title TEXT NOT NULL,
      value NUMERIC(15,2) NOT NULL DEFAULT 0,
      stage TEXT NOT NULL DEFAULT 'Qualification',
      probability NUMERIC(5,2) NOT NULL DEFAULT 10,
      expected_close DATE,
      owner_id TEXT,
      region TEXT,
      product_group TEXT,
      competitor TEXT,
      lost_reason TEXT,
      notes TEXT,
      closed_at TIMESTAMPTZ,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_opps_stage ON crm_opportunities(stage);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_opps_cust ON crm_opportunities(customer_id);`,

    `CREATE TABLE IF NOT EXISTS crm_enquiries (
      id TEXT PRIMARY KEY,
      enq_no TEXT UNIQUE NOT NULL,
      enq_date DATE NOT NULL DEFAULT CURRENT_DATE,
      customer_id TEXT NOT NULL,
      contact_id TEXT,
      opportunity_id TEXT,
      supplier_id TEXT,
      quote_due_date DATE,
      required_delivery_date DATE,
      finish_tolerance_tests TEXT,
      drawing_revision TEXT DEFAULT 'A',
      items JSONB NOT NULL DEFAULT '[]'::jsonb,
      drawings JSONB NOT NULL DEFAULT '[]'::jsonb,
      status TEXT NOT NULL DEFAULT 'Open',
      regret_reason TEXT,
      notes TEXT,
      owner_id TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_enq_cust ON crm_enquiries(customer_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_enq_status ON crm_enquiries(status);`,

    `CREATE TABLE IF NOT EXISTS crm_costings (
      id TEXT PRIMARY KEY,
      costing_no TEXT UNIQUE NOT NULL,
      costing_date DATE NOT NULL DEFAULT CURRENT_DATE,
      enquiry_id TEXT NOT NULL,
      customer_id TEXT,
      feasible TEXT NOT NULL DEFAULT 'Yes',
      deviation_notes TEXT,
      bom_lines JSONB NOT NULL DEFAULT '[]'::jsonb,
      routing_lines JSONB NOT NULL DEFAULT '[]'::jsonb,
      order_qty NUMERIC(15,3) NOT NULL DEFAULT 1,
      material_cost NUMERIC(15,2) NOT NULL DEFAULT 0,
      machining_cost NUMERIC(15,2) NOT NULL DEFAULT 0,
      finishing_cost NUMERIC(15,2) NOT NULL DEFAULT 0,
      tooling_cost NUMERIC(15,2) NOT NULL DEFAULT 0,
      tooling_mode TEXT NOT NULL DEFAULT 'Amortized',
      tooling_per_piece NUMERIC(15,2) NOT NULL DEFAULT 0,
      overhead_cost NUMERIC(15,2) NOT NULL DEFAULT 0,
      packing_cost NUMERIC(15,2) NOT NULL DEFAULT 0,
      total_cost_per_piece NUMERIC(15,2) NOT NULL DEFAULT 0,
      capacity_check TEXT NOT NULL DEFAULT 'Available',
      lead_time_days INTEGER NOT NULL DEFAULT 15,
      approval_status TEXT NOT NULL DEFAULT 'Draft',
      return_comment TEXT,
      approved_by TEXT,
      approved_at TIMESTAMPTZ,
      prepared_by TEXT,
      notes TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_costing_enq ON crm_costings(enquiry_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_costing_status ON crm_costings(approval_status);`,

    `CREATE TABLE IF NOT EXISTS crm_quotations (
      id TEXT PRIMARY KEY,
      quote_no TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      parent_quote_id TEXT,
      quote_date DATE NOT NULL DEFAULT CURRENT_DATE,
      customer_id TEXT NOT NULL,
      contact_id TEXT,
      opportunity_id TEXT,
      enquiry_id TEXT,
      costing_id TEXT,
      drawing_flagged BOOLEAN NOT NULL DEFAULT false,
      lines JSONB NOT NULL DEFAULT '[]'::jsonb,
      price_breaks JSONB NOT NULL DEFAULT '[]'::jsonb,
      tooling_charge NUMERIC(15,2) NOT NULL DEFAULT 0,
      subtotal NUMERIC(15,2) NOT NULL DEFAULT 0,
      tax_total NUMERIC(15,2) NOT NULL DEFAULT 0,
      grand_total NUMERIC(15,2) NOT NULL DEFAULT 0,
      margin_pct NUMERIC(8,2) NOT NULL DEFAULT 0,
      required_approver TEXT NOT NULL DEFAULT 'None',
      payment_terms TEXT DEFAULT '30 days',
      delivery_terms TEXT,
      lead_time_days INTEGER DEFAULT 30,
      valid_until DATE,
      status TEXT NOT NULL DEFAULT 'Draft',
      approved_by TEXT,
      approved_at TIMESTAMPTZ,
      sent_at TIMESTAMPTZ,
      decision_at TIMESTAMPTZ,
      decision_note TEXT,
      owner_id TEXT,
      notes TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (quote_no, revision)
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_quotes_cust ON crm_quotations(customer_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_quotes_status ON crm_quotations(status);`,

    `CREATE TABLE IF NOT EXISTS crm_samples (
      id TEXT PRIMARY KEY,
      sample_no TEXT UNIQUE NOT NULL,
      enquiry_id TEXT,
      customer_id TEXT NOT NULL,
      product_id TEXT,
      part_name TEXT NOT NULL,
      qty NUMERIC(15,3) NOT NULL DEFAULT 1,
      charge_type TEXT NOT NULL DEFAULT 'Free',
      due_date DATE,
      status TEXT NOT NULL DEFAULT 'Requested',
      dispatched_at TIMESTAMPTZ,
      courier TEXT,
      tracking_no TEXT,
      inspection_report_url TEXT,
      result TEXT NOT NULL DEFAULT 'Awaited',
      customer_remarks TEXT,
      result_date DATE,
      parent_sample_id TEXT,
      owner_id TEXT,
      notes TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_samples_enq ON crm_samples(enquiry_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_samples_cust ON crm_samples(customer_id);`,

    `CREATE TABLE IF NOT EXISTS crm_sales_orders (
      id TEXT PRIMARY KEY,
      so_no TEXT UNIQUE NOT NULL,
      so_date DATE NOT NULL DEFAULT CURRENT_DATE,
      customer_id TEXT NOT NULL,
      customer_po_no TEXT,
      customer_po_date DATE,
      customer_po_file TEXT,
      quotation_id TEXT,
      enquiry_id TEXT,
      ship_to_address TEXT,
      lines JSONB NOT NULL DEFAULT '[]'::jsonb,
      delivery_schedule JSONB NOT NULL DEFAULT '[]'::jsonb,
      subtotal NUMERIC(15,2) NOT NULL DEFAULT 0,
      tax_total NUMERIC(15,2) NOT NULL DEFAULT 0,
      grand_total NUMERIC(15,2) NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'Draft',
      credit_checked_ok BOOLEAN NOT NULL DEFAULT false,
      credit_snapshot JSONB,
      sample_override_note TEXT,
      linked_erp_order_id TEXT,
      linked_batch_id TEXT,
      amend_note TEXT,
      owner_id TEXT,
      notes TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_so_cust ON crm_sales_orders(customer_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_so_status ON crm_sales_orders(status);`,

    `CREATE TABLE IF NOT EXISTS crm_activities (
      id TEXT PRIMARY KEY,
      act_no TEXT UNIQUE NOT NULL,
      activity_type TEXT NOT NULL DEFAULT 'Call',
      related_type TEXT NOT NULL,
      related_id TEXT NOT NULL,
      related_label TEXT,
      subject TEXT NOT NULL,
      due_at TIMESTAMPTZ NOT NULL,
      assigned_to TEXT,
      priority TEXT NOT NULL DEFAULT 'Normal',
      outcome_notes TEXT,
      status TEXT NOT NULL DEFAULT 'Open',
      completed_at TIMESTAMPTZ,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_act_due ON crm_activities(due_at);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_act_related ON crm_activities(related_type, related_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_act_status ON crm_activities(status);`,

    `CREATE TABLE IF NOT EXISTS crm_complaints (
      id TEXT PRIMARY KEY,
      cmp_no TEXT UNIQUE NOT NULL,
      complaint_date DATE NOT NULL DEFAULT CURRENT_DATE,
      customer_id TEXT NOT NULL,
      order_ref TEXT,
      invoice_ref TEXT,
      product_id TEXT,
      product_name TEXT,
      batch_no TEXT,
      defect_type TEXT NOT NULL DEFAULT 'Dimension',
      defect_qty NUMERIC(15,3) NOT NULL DEFAULT 1,
      severity TEXT NOT NULL DEFAULT 'Major',
      containment_note TEXT,
      root_cause TEXT,
      capa TEXT,
      resolution TEXT,
      status TEXT NOT NULL DEFAULT 'Open',
      photos JSONB NOT NULL DEFAULT '[]'::jsonb,
      assigned_to TEXT,
      linked_return_no TEXT,
      closed_at TIMESTAMPTZ,
      notes TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_cmp_cust ON crm_complaints(customer_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_cmp_status ON crm_complaints(status);`,

    `CREATE TABLE IF NOT EXISTS crm_notes (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      body TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_notes_entity ON crm_notes(entity_type, entity_id);`,

    `CREATE TABLE IF NOT EXISTS crm_attachments (
      id TEXT PRIMARY KEY,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      file_name TEXT NOT NULL,
      file_url TEXT NOT NULL,
      mime_type TEXT,
      size_bytes INTEGER,
      category TEXT DEFAULT 'General',
      revision TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_by_name TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_att_entity ON crm_attachments(entity_type, entity_id);`,

    // ─── Extended Zoho-style fields on crm_leads (additive, idempotent) ───
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS lead_image TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS salutation TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS first_name TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS last_name TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS title TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS mobile TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS fax TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS website TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS no_of_employees INTEGER;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS annual_revenue NUMERIC(15,2);`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS rating TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS email_opt_out BOOLEAN NOT NULL DEFAULT false;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS skype_id TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS secondary_email TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS twitter TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS address_line TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS flat_no TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS street TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'India';`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS zip_code TEXT;`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS latitude NUMERIC(10,7);`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS longitude NUMERIC(10,7);`,
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS description TEXT;`,

    // ─── Extended Zoho-style standalone fields on crm_contacts (additive, idempotent) ───
    `ALTER TABLE crm_contacts ALTER COLUMN customer_id DROP NOT NULL;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS contact_no TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS contact_image TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS owner_id TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS lead_source TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS salutation TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS first_name TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS last_name TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS vendor_id TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS vendor_name TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS title TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS department TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS other_phone TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS home_phone TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS mobile TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS fax TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS dob DATE;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS assistant TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS asst_phone TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS email_opt_out BOOLEAN NOT NULL DEFAULT false;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS skype_id TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS secondary_email TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS twitter TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS reporting_to TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS mailing_address TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS mailing_flat_no TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS mailing_street TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS mailing_city TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS mailing_state TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS mailing_country TEXT DEFAULT 'India';`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS mailing_zip TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS mailing_lat NUMERIC(10,7);`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS mailing_lng NUMERIC(10,7);`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS other_address TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS other_flat_no TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS other_street TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS other_city TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS other_state TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS other_country TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS other_zip TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS other_lat NUMERIC(10,7);`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS other_lng NUMERIC(10,7);`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS description TEXT;`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_contacts_no ON crm_contacts(contact_no) WHERE contact_no IS NOT NULL;`,
    `CREATE INDEX IF NOT EXISTS idx_crm_contacts_owner ON crm_contacts(owner_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_contacts_vendor ON crm_contacts(vendor_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_leads_source ON crm_leads(source);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_leads_coords ON crm_leads(latitude, longitude);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_contacts_coords ON crm_contacts(mailing_lat, mailing_lng);`,

    // ─── Zoho-style CRM Accounts table (additive, idempotent, linked optionally to ERP Customer) ───
    `CREATE TABLE IF NOT EXISTS crm_accounts (
      id TEXT PRIMARY KEY,
      account_no TEXT UNIQUE NOT NULL,
      customer_id TEXT,
      account_image TEXT,
      owner_id TEXT,
      account_name TEXT NOT NULL,
      account_site TEXT,
      parent_account_id TEXT,
      account_number TEXT,
      account_type TEXT,
      industry TEXT,
      annual_revenue NUMERIC(15,2),
      rating TEXT,
      phone TEXT,
      fax TEXT,
      website TEXT,
      ticker_symbol TEXT,
      ownership TEXT,
      employees INTEGER,
      sic_code TEXT,
      billing_address TEXT,
      billing_flat_no TEXT,
      billing_street TEXT,
      billing_city TEXT,
      billing_state TEXT,
      billing_country TEXT DEFAULT 'India',
      billing_zip TEXT,
      billing_lat NUMERIC(10,7),
      billing_lng NUMERIC(10,7),
      shipping_address TEXT,
      shipping_flat_no TEXT,
      shipping_street TEXT,
      shipping_city TEXT,
      shipping_state TEXT,
      shipping_country TEXT,
      shipping_zip TEXT,
      shipping_lat NUMERIC(10,7),
      shipping_lng NUMERIC(10,7),
      description TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_accounts_customer ON crm_accounts(customer_id) WHERE customer_id IS NOT NULL;`,
    `CREATE INDEX IF NOT EXISTS idx_crm_accounts_owner ON crm_accounts(owner_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_accounts_parent ON crm_accounts(parent_account_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_accounts_name ON crm_accounts(LOWER(account_name));`,
    `CREATE INDEX IF NOT EXISTS idx_crm_accounts_coords ON crm_accounts(billing_lat, billing_lng);`,

    // ─── Zoho-style Activities Suite: Tasks, Meetings, Calls (additive, idempotent) ───
    `CREATE TABLE IF NOT EXISTS crm_tasks (
      id TEXT PRIMARY KEY,
      task_no TEXT UNIQUE NOT NULL,
      owner_id TEXT,
      send_notification_email BOOLEAN NOT NULL DEFAULT false,
      notification_sent_at TIMESTAMPTZ,
      subject TEXT NOT NULL,
      due_date DATE,
      name_type TEXT DEFAULT 'Contact',
      name_id TEXT,
      name_label TEXT,
      related_type TEXT DEFAULT 'Account',
      related_id TEXT,
      related_label TEXT,
      status TEXT NOT NULL DEFAULT 'Not Started',
      priority TEXT NOT NULL DEFAULT 'High',
      repeat_enabled BOOLEAN NOT NULL DEFAULT false,
      repeat_rule JSONB,
      reminder_enabled BOOLEAN NOT NULL DEFAULT false,
      reminder_at TIMESTAMPTZ,
      reminder_type TEXT DEFAULT 'Pop-up',
      description TEXT,
      closed_at TIMESTAMPTZ,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_tasks_status ON crm_tasks(status);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_tasks_owner ON crm_tasks(owner_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_tasks_due ON crm_tasks(due_date);`,

    `CREATE TABLE IF NOT EXISTS crm_meetings (
      id TEXT PRIMARY KEY,
      meeting_no TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      meeting_venue TEXT NOT NULL DEFAULT 'Client location',
      location TEXT,
      meeting_url TEXT,
      latitude NUMERIC(10,7),
      longitude NUMERIC(10,7),
      all_day BOOLEAN NOT NULL DEFAULT false,
      start_at TIMESTAMPTZ NOT NULL,
      end_at TIMESTAMPTZ NOT NULL,
      host_id TEXT,
      participants JSONB NOT NULL DEFAULT '[]'::jsonb,
      invite_emails JSONB NOT NULL DEFAULT '[]'::jsonb,
      send_invite_email BOOLEAN NOT NULL DEFAULT true,
      invites_sent_at TIMESTAMPTZ,
      invite_results JSONB,
      name_type TEXT DEFAULT 'Contact',
      name_id TEXT,
      name_label TEXT,
      related_type TEXT DEFAULT 'Account',
      related_id TEXT,
      related_label TEXT,
      repeat_enabled BOOLEAN NOT NULL DEFAULT false,
      repeat_rule JSONB,
      reminder_minutes INTEGER,
      status TEXT NOT NULL DEFAULT 'Scheduled',
      description TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_meetings_host ON crm_meetings(host_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_meetings_range ON crm_meetings(start_at, end_at);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_meetings_status ON crm_meetings(status);`,

    `CREATE TABLE IF NOT EXISTS crm_calls (
      id TEXT PRIMARY KEY,
      call_no TEXT UNIQUE NOT NULL,
      call_for_type TEXT DEFAULT 'Contact',
      call_for_id TEXT,
      call_for_label TEXT,
      related_type TEXT DEFAULT 'Account',
      related_id TEXT,
      related_label TEXT,
      call_type TEXT NOT NULL DEFAULT 'Outbound',
      call_status TEXT NOT NULL DEFAULT 'Scheduled',
      start_at TIMESTAMPTZ NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      owner_id TEXT,
      subject TEXT NOT NULL,
      reminder_minutes INTEGER,
      call_purpose TEXT,
      call_agenda TEXT,
      call_result TEXT,
      description TEXT,
      completed_at TIMESTAMPTZ,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_calls_owner ON crm_calls(owner_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_calls_start ON crm_calls(start_at);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_calls_status ON crm_calls(call_status);`,

    // ─── Zoho-style CRM Accounts table (additive, idempotent, linked optionally to ERP Customer) ───
    `CREATE TABLE IF NOT EXISTS crm_accounts (
      id TEXT PRIMARY KEY,
      account_no TEXT UNIQUE NOT NULL,
      customer_id TEXT,
      account_image TEXT,
      owner_id TEXT,
      account_name TEXT NOT NULL,
      account_site TEXT,
      parent_account_id TEXT,
      account_number TEXT,
      account_type TEXT,
      industry TEXT,
      annual_revenue NUMERIC(15,2),
      rating TEXT,
      phone TEXT,
      fax TEXT,
      website TEXT,
      ticker_symbol TEXT,
      ownership TEXT,
      employees INTEGER,
      sic_code TEXT,
      billing_address TEXT,
      billing_flat_no TEXT,
      billing_street TEXT,
      billing_city TEXT,
      billing_state TEXT,
      billing_country TEXT DEFAULT 'India',
      billing_zip TEXT,
      billing_lat NUMERIC(10,7),
      billing_lng NUMERIC(10,7),
      shipping_address TEXT,
      shipping_flat_no TEXT,
      shipping_street TEXT,
      shipping_city TEXT,
      shipping_state TEXT,
      shipping_country TEXT,
      shipping_zip TEXT,
      shipping_lat NUMERIC(10,7),
      shipping_lng NUMERIC(10,7),
      description TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_crm_accounts_customer ON crm_accounts(customer_id) WHERE customer_id IS NOT NULL;`,
    `CREATE INDEX IF NOT EXISTS idx_crm_accounts_owner ON crm_accounts(owner_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_accounts_parent ON crm_accounts(parent_account_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_accounts_name ON crm_accounts(LOWER(account_name));`,
    `CREATE INDEX IF NOT EXISTS idx_crm_accounts_coords ON crm_accounts(billing_lat, billing_lng);`,

    // ─── Zoho-style Activities Suite: Tasks, Meetings, Calls (additive, idempotent) ───
    `CREATE TABLE IF NOT EXISTS crm_tasks (
      id TEXT PRIMARY KEY,
      task_no TEXT UNIQUE NOT NULL,
      owner_id TEXT,
      send_notification_email BOOLEAN NOT NULL DEFAULT false,
      notification_sent_at TIMESTAMPTZ,
      subject TEXT NOT NULL,
      due_date DATE,
      name_type TEXT DEFAULT 'Contact',
      name_id TEXT,
      name_label TEXT,
      related_type TEXT DEFAULT 'Account',
      related_id TEXT,
      related_label TEXT,
      status TEXT NOT NULL DEFAULT 'Not Started',
      priority TEXT NOT NULL DEFAULT 'High',
      repeat_enabled BOOLEAN NOT NULL DEFAULT false,
      repeat_rule JSONB,
      reminder_enabled BOOLEAN NOT NULL DEFAULT false,
      reminder_at TIMESTAMPTZ,
      reminder_type TEXT DEFAULT 'Pop-up',
      description TEXT,
      closed_at TIMESTAMPTZ,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_tasks_status ON crm_tasks(status);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_tasks_owner ON crm_tasks(owner_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_tasks_due ON crm_tasks(due_date);`,

    `CREATE TABLE IF NOT EXISTS crm_meetings (
      id TEXT PRIMARY KEY,
      meeting_no TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      meeting_venue TEXT NOT NULL DEFAULT 'Client location',
      location TEXT,
      meeting_url TEXT,
      latitude NUMERIC(10,7),
      longitude NUMERIC(10,7),
      all_day BOOLEAN NOT NULL DEFAULT false,
      start_at TIMESTAMPTZ NOT NULL,
      end_at TIMESTAMPTZ NOT NULL,
      host_id TEXT,
      participants JSONB NOT NULL DEFAULT '[]'::jsonb,
      invite_emails JSONB NOT NULL DEFAULT '[]'::jsonb,
      send_invite_email BOOLEAN NOT NULL DEFAULT true,
      invites_sent_at TIMESTAMPTZ,
      invite_results JSONB,
      name_type TEXT DEFAULT 'Contact',
      name_id TEXT,
      name_label TEXT,
      related_type TEXT DEFAULT 'Account',
      related_id TEXT,
      related_label TEXT,
      repeat_enabled BOOLEAN NOT NULL DEFAULT false,
      repeat_rule JSONB,
      reminder_minutes INTEGER,
      status TEXT NOT NULL DEFAULT 'Scheduled',
      description TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_meetings_host ON crm_meetings(host_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_meetings_range ON crm_meetings(start_at, end_at);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_meetings_status ON crm_meetings(status);`,

    `CREATE TABLE IF NOT EXISTS crm_calls (
      id TEXT PRIMARY KEY,
      call_no TEXT UNIQUE NOT NULL,
      call_for_type TEXT DEFAULT 'Contact',
      call_for_id TEXT,
      call_for_label TEXT,
      related_type TEXT DEFAULT 'Account',
      related_id TEXT,
      related_label TEXT,
      call_type TEXT NOT NULL DEFAULT 'Outbound',
      call_status TEXT NOT NULL DEFAULT 'Scheduled',
      start_at TIMESTAMPTZ NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      owner_id TEXT,
      subject TEXT NOT NULL,
      reminder_minutes INTEGER,
      call_purpose TEXT,
      call_agenda TEXT,
      call_result TEXT,
      description TEXT,
      completed_at TIMESTAMPTZ,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_by TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_calls_owner ON crm_calls(owner_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_calls_start ON crm_calls(start_at);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_calls_status ON crm_calls(call_status);`,

    // ─── Map / Location & Deals columns on crm_opportunities (Deals) ───
    `ALTER TABLE crm_opportunities ALTER COLUMN customer_id DROP NOT NULL;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS account_id TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS account_name TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS contact_id TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS contact_name TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS deal_type TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS next_step TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS lead_source TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS campaign_source TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS description TEXT;`,
    `CREATE INDEX IF NOT EXISTS idx_crm_opps_account ON crm_opportunities(account_id);`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS address_line TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS city TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS state TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS country TEXT DEFAULT 'India';`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS zip_code TEXT;`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS latitude NUMERIC(10,7);`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS longitude NUMERIC(10,7);`,

    // ─── Campaigns module (accessible at /crm/activities and /crm/campaigns) ───
    `CREATE TABLE IF NOT EXISTS crm_campaigns (
      id TEXT PRIMARY KEY,
      campaign_no TEXT UNIQUE NOT NULL,
      campaign_name TEXT NOT NULL,
      owner_id TEXT,
      campaign_type TEXT,
      status TEXT,
      start_date DATE,
      end_date DATE,
      expected_revenue NUMERIC(14,2) DEFAULT 0,
      budgeted_cost NUMERIC(14,2) DEFAULT 0,
      actual_cost NUMERIC(14,2) DEFAULT 0,
      expected_response TEXT,
      numbers_sent INTEGER,
      parent_campaign_id TEXT,
      description TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_by TEXT,
      updated_by TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );`,
    `CREATE INDEX IF NOT EXISTS idx_crm_campaigns_status ON crm_campaigns(status);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_campaigns_type ON crm_campaigns(campaign_type);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_campaigns_owner ON crm_campaigns(owner_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_campaigns_parent ON crm_campaigns(parent_campaign_id);`,

    // ─── Cross-module Foreign-Key Link Columns + Safe Backfill (Lead <-> Contact <-> Account <-> Deal <-> Campaign) ───
    `ALTER TABLE crm_leads ADD COLUMN IF NOT EXISTS converted_contact_id TEXT;`,
    `CREATE INDEX IF NOT EXISTS idx_crm_leads_conv_contact ON crm_leads(converted_contact_id);`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS lead_id TEXT;`,
    `ALTER TABLE crm_contacts ADD COLUMN IF NOT EXISTS account_id TEXT;`,
    `CREATE INDEX IF NOT EXISTS idx_crm_contacts_lead ON crm_contacts(lead_id);`,
    `CREATE INDEX IF NOT EXISTS idx_crm_contacts_account ON crm_contacts(account_id);`,
    `ALTER TABLE crm_opportunities ADD COLUMN IF NOT EXISTS campaign_id TEXT;`,
    `CREATE INDEX IF NOT EXISTS idx_crm_opps_campaign ON crm_opportunities(campaign_id);`,

    // Backfill crm_contacts.lead_id from legacy "Converted from LD-XXXX" notes
    `UPDATE crm_contacts ct
     SET lead_id = l.id
     FROM crm_leads l
     WHERE ct.lead_id IS NULL
       AND ct.notes = 'Converted from ' || l.lead_no;`,

    // Backfill crm_leads.converted_contact_id from linked crm_contacts
    `UPDATE crm_leads l
     SET converted_contact_id = ct.id
     FROM crm_contacts ct
     WHERE l.converted_contact_id IS NULL
       AND ct.lead_id = l.id;`,

    // Backfill crm_contacts.account_id from matching crm_accounts.customer_id
    `UPDATE crm_contacts ct
     SET account_id = a.id
     FROM crm_accounts a
     WHERE ct.account_id IS NULL
       AND ct.customer_id IS NOT NULL
       AND a.customer_id = ct.customer_id
       AND a.is_active = true;`,

    // Backfill crm_opportunities.account_id from matching crm_accounts.customer_id
    `UPDATE crm_opportunities o
     SET account_id = a.id
     FROM crm_accounts a
     WHERE o.account_id IS NULL
       AND o.customer_id IS NOT NULL
       AND a.customer_id = o.customer_id
       AND a.is_active = true;`,

    // Backfill crm_opportunities.contact_id from converted lead's contact
    `UPDATE crm_opportunities o
     SET contact_id = l.converted_contact_id
     FROM crm_leads l
     WHERE o.contact_id IS NULL
       AND o.lead_id = l.id
       AND l.converted_contact_id IS NOT NULL;`,

    // Backfill crm_opportunities.campaign_id from matching crm_campaigns
    `UPDATE crm_opportunities o
     SET campaign_id = cm.id
     FROM crm_campaigns cm
     WHERE o.campaign_id IS NULL
       AND o.campaign_source IS NOT NULL
       AND (LOWER(o.campaign_source) = LOWER(cm.campaign_name) OR o.campaign_source = cm.campaign_no);`,

    // Heal converted Lead -> Contact email/phone/name drift ONLY where Lead was updated more recently than Contact
    `UPDATE crm_contacts ct
     SET email = COALESCE(NULLIF(l.email,''), ct.email),
         phone = COALESCE(NULLIF(l.phone,''), ct.phone),
         mobile = COALESCE(NULLIF(l.mobile,''), ct.mobile),
         name = COALESCE(NULLIF(l.contact_person,''), ct.name),
         updated_at = NOW()
     FROM crm_leads l
     WHERE (ct.lead_id = l.id OR ct.id = l.converted_contact_id)
       AND l.updated_at > ct.updated_at
       AND (
         COALESCE(ct.email,'') IS DISTINCT FROM COALESCE(l.email,'')
         OR COALESCE(ct.phone,'') IS DISTINCT FROM COALESCE(l.phone,'')
         OR COALESCE(ct.mobile,'') IS DISTINCT FROM COALESCE(l.mobile,'')
       );`,
  ];

  let applied = 0;
  const errors = [];
  for (const sql of statements) {
    try {
      await prisma.$executeRawUnsafe(sql);
      applied += 1;
    } catch (err) {
      errors.push({ sql: sql.slice(0, 80), message: err.message });
      console.warn('[ensureCrmSchema] Statement warning:', err.message);
    }
  }

  // Seed sequences & configuration defaults idempotently (no fake business records)
  const nowIst = new Date();
  let fyYear = nowIst.getFullYear();
  let fyMonth = nowIst.getMonth() + 1;
  try {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit' }).formatToParts(nowIst);
    fyYear = parseInt(parts.find((p) => p.type === 'year')?.value || fyYear, 10);
    fyMonth = parseInt(parts.find((p) => p.type === 'month')?.value || fyMonth, 10);
  } catch { /* fallback to local clock */ }
  const fyStart = fyMonth >= 4 ? fyYear : fyYear - 1;
  const seedPeriodKey = Number(
    `${String(fyStart).slice(-2)}${String(fyStart + 1).slice(-2)}${String(fyMonth).padStart(2, '0')}`
  );
  for (const [prefix, label, nextNum, padding, yearlyReset] of DEFAULT_SEQUENCES) {
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_sequences (prefix, label, next_num, padding, yearly_reset, last_year)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (prefix) DO NOTHING`,
        prefix, label, nextNum, padding, yearlyReset, seedPeriodKey
      );
      applied += 1;
    } catch (err) {
      errors.push({ sql: `seed seq ${prefix}`, message: err.message });
    }
  }

  const defaultSettings = [
    ['stages', DEFAULT_STAGES],
    ['dropdowns', DEFAULT_DROPDOWNS],
    ['margin_rules', DEFAULT_MARGIN_RULES],
    ['role_matrix', DEFAULT_ROLE_MATRIX],
    ['alerts', DEFAULT_ALERTS],
    ['templates', DEFAULT_TEMPLATES],
    ['sales_targets', { defaultMonthlyTarget: 0, byUser: {} }],
  ];
  for (const [key, val] of defaultSettings) {
    try {
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_settings (key, value_json)
         VALUES ($1, $2::jsonb)
         ON CONFLICT (key) DO NOTHING`,
        key, JSON.stringify(val)
      );
      applied += 1;
    } catch (err) {
      errors.push({ sql: `seed setting ${key}`, message: err.message });
    }
  }

  try {
    await prisma.$executeRawUnsafe(
      `INSERT INTO crm_price_lists (id, name, financial_year, valid_from, valid_to, is_default, items)
       VALUES ('pl-default-fy2627', 'FY 2026-27 Standard Price List', 'FY 2026-27', '2026-04-01', '2027-03-31', true, '[]'::jsonb)
       ON CONFLICT (id) DO NOTHING`
    );
    applied += 1;
  } catch (err) {
    errors.push({ sql: 'seed default price list', message: err.message });
  }

  if (errors.length === 0) isEnsured = true;
  return { applied, errors };
}

if (require.main === module) {
  ensureCrmSchema(defaultPrisma, true)
    .then(async (res) => {
      console.log(`CRM schema check completed (${res.applied} statements executed, ${res.errors.length} warnings).`);
      await defaultPrisma.$disconnect();
      if (res.errors.length > 0) process.exit(1);
    })
    .catch(async (err) => {
      console.error('CRM schema migration failed:', err);
      await defaultPrisma.$disconnect();
      process.exit(1);
    });
}

module.exports = { ensureCrmSchema };
