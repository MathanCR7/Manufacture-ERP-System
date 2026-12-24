const prisma = require('../../database/prisma');
const { ensureCrmSchema } = require('../../database/migrations/ensure_crm_schema');
const {
  newId,
  num,
  round2,
  toIsoDate,
  getUserId,
  getUserName,
  isSalesHeadOrAdmin,
  INDIAN_STATES,
  stateNameFromGstin,
  nextCrmNumber,
  getAllSettingsMap,
  logCrmAudit,
  logFieldChanges,
  getStageProbability,
  fetchLiveCustomerMap,
  promoteCrmUploadToRecordFolder,
} = require('./crm.helpers');

let schemaBootPromise = null;
async function ensureReady() {
  if (!schemaBootPromise) {
    schemaBootPromise = ensureCrmSchema(prisma, false)
      .then((res) => {
        if (res?.errors?.length > 0) schemaBootPromise = null;
        return res;
      })
      .catch((err) => {
        schemaBootPromise = null;
        throw err;
      });
  }
  await schemaBootPromise;
}

async function queryCrmRowsWithRetry(sql, ...params) {
  try {
    return await prisma.$queryRawUnsafe(sql, ...params);
  } catch (err) {
    const code = err?.meta?.code || err?.code;
    const msg = String(err?.meta?.message || err?.message || '');
    if (code === '42703' || code === '42P01' || msg.includes('does not exist')) {
      schemaBootPromise = null;
      await ensureCrmSchema(prisma, true);
      return prisma.$queryRawUnsafe(sql, ...params);
    }
    throw err;
  }
}

const optStr = (v) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};
const optInt = (v) => {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = parseInt(String(v).replace(/,/g, ''), 10);
  return Number.isFinite(n) ? n : null;
};
const optDec = (v) => {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};
const cleanEmail = (v) => {
  const s = optStr(v);
  return s ? s.toLowerCase() : null;
};
const composeFullName = (salutation, firstName, lastName, fallback) => {
  const sal = salutation && salutation !== '-None-' ? String(salutation).trim() : '';
  const parts = [sal, optStr(firstName), optStr(lastName)].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : (optStr(fallback) || '');
};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

class CrmCoreController {
  // ─────────────────────── AVATAR IMAGE UPLOAD ───────────────────────
  async uploadImage(req, res, next) {
    try {
      if (!req.file) return res.status(400).json({ message: 'No image file provided.' });
      const pathMod = require('path');
      const uploadsRoot = pathMod.join(__dirname, '../../../uploads');
      const relPath = pathMod.relative(uploadsRoot, req.file.path).replace(/\\/g, '/').replace(/^\/+/, '');
      const url = `/uploads/${relPath}`;
      res.status(201).json({ url, fileName: req.file.originalname, mimeType: req.file.mimetype, size: req.file.size });
    } catch (err) {
      next(err);
    }
  }

  // ─────────────────────── BOOTSTRAP & LIVE ERP LOOKUPS ───────────────────────
  async getBootstrap(req, res, next) {
    try {
      await ensureReady();
      const [settings, sequences, priceLists, users, customerMap, suppliers, products, rawMaterials, batches] =
        await Promise.all([
          getAllSettingsMap(),
          prisma.$queryRawUnsafe(`SELECT * FROM crm_sequences ORDER BY prefix ASC`),
          prisma.$queryRawUnsafe(`SELECT * FROM crm_price_lists WHERE is_active = true ORDER BY is_default DESC, name ASC`),
          prisma.$queryRawUnsafe(`SELECT id, name, email, role::text AS role, "isActive" FROM "User" WHERE "isActive" = true ORDER BY name ASC`),
          fetchLiveCustomerMap(),
          prisma.$queryRawUnsafe(`SELECT id, name, "contactPerson", phone, email, gstin, pan, address, status FROM "Supplier" ORDER BY name ASC`),
          prisma.$queryRawUnsafe(`
            SELECT p.id, p.code, p.name, p.sale_price::float AS sale_price, p.total_cost::float AS total_cost,
                   p.current_stock::float AS current_stock, p.cgst::float AS cgst, p.sgst::float AS sgst, p.igst::float AS igst,
                   COALESCE(u.abbreviation, 'PCS') AS uom, COALESCE(c.name, 'General') AS category,
                   p.sku, p.hsn_code
            FROM products p
            LEFT JOIN "UOM" u ON u.id = p.unit_id
            LEFT JOIN product_categories c ON c.id = p.category_id
            WHERE p.deleted_at IS NULL
            ORDER BY p.name ASC
          `).catch(() => prisma.$queryRawUnsafe(`
            SELECT p.id, p.code, p.name, p.sale_price::float AS sale_price, p.total_cost::float AS total_cost,
                   p.current_stock::float AS current_stock, p.cgst::float AS cgst, p.sgst::float AS sgst, p.igst::float AS igst,
                   'PCS' AS uom, 'General' AS category, p.sku, NULL::text AS hsn_code
            FROM products p
            WHERE p.deleted_at IS NULL
            ORDER BY p.name ASC
          `)),
          prisma.$queryRawUnsafe(`
            SELECT r.id, r.code, r.name, r."ratePerUnit"::float AS rate, r."currentStock"::float AS stock,
                   r."hsnCode" AS hsn_code, COALESCE(u.abbreviation, 'kg') AS uom,
                   COALESCE(c.name, 'Raw Material') AS category
            FROM "RawMaterial" r
            LEFT JOIN "UOM" u ON u.id = r."unitId"
            LEFT JOIN "RMCategory" c ON c.id = r."categoryId"
            ORDER BY r.name ASC
          `).catch(() => prisma.$queryRawUnsafe(`
            SELECT r.id, r.code, r.name, r."ratePerUnit"::float AS rate, r."currentStock"::float AS stock,
                   r."hsnCode" AS hsn_code, 'kg' AS uom, 'Raw Material' AS category
            FROM "RawMaterial" r ORDER BY r.name ASC
          `)),
          prisma.$queryRawUnsafe(`
            SELECT b.id, b.reference_no, b.batch_no, b.product_id, p.name AS product_name,
                   b.status, b.quantity::float AS quantity, COALESCE(b.good_quantity, 0)::float AS good_quantity
            FROM production_batches b
            LEFT JOIN products p ON p.id = b.product_id
            WHERE b.deleted_at IS NULL
            ORDER BY b.created_at DESC
            LIMIT 200
          `).catch(() => []),
        ]);

      const customers = [...customerMap.values()];
      const states = Object.entries(INDIAN_STATES).map(([code, name]) => ({ code, name }));

      res.json({
        settings,
        sequences,
        priceLists,
        users,
        customers,
        suppliers,
        products,
        rawMaterials,
        batches,
        states,
        currentUser: {
          id: getUserId(req),
          name: getUserName(req),
          role: req.user?.role,
          isSalesHead: isSalesHeadOrAdmin(req.user?.role),
        },
      });
    } catch (err) {
      next(err);
    }
  }

  // ─────────────────────── 1. CRM DASHBOARD ───────────────────────
  async getDashboard(req, res, next) {
    try {
      await ensureReady();
      const { from, to, ownerId, region, productGroup } = req.query;
      const start = toIsoDate(from);
      const end = toIsoDate(to);
      const canSeeAll = isSalesHeadOrAdmin(req.user?.role);
      const effectiveOwner = canSeeAll ? (ownerId || null) : getUserId(req);

      const oppParams = [];
      const oppWhere = ['o.is_active = true'];
      if (effectiveOwner) { oppParams.push(effectiveOwner); oppWhere.push(`o.owner_id = $${oppParams.length}`); }
      if (region) { oppParams.push(region); oppWhere.push(`LOWER(COALESCE(o.region, '')) = LOWER($${oppParams.length})`); }
      if (productGroup) { oppParams.push(productGroup); oppWhere.push(`LOWER(COALESCE(o.product_group, '')) = LOWER($${oppParams.length})`); }
      if (start) { oppParams.push(start); oppWhere.push(`o.created_at::date >= $${oppParams.length}::date`); }
      if (end) { oppParams.push(end); oppWhere.push(`o.created_at::date <= $${oppParams.length}::date`); }

      const [
        opps,
        quotes,
        activities,
        complaints,
        leadsCountRows,
        enqCountRows,
        erpSummaryRows,
        supplierCountRows,
        customerMap,
        stagesCfg,
        alertsCfg,
      ] = await Promise.all([
        prisma.$queryRawUnsafe(`
          SELECT o.*, u.name AS owner_name
          FROM crm_opportunities o
          LEFT JOIN "User" u ON u.id = o.owner_id
          WHERE ${oppWhere.join(' AND ')}
        `, ...oppParams),
        prisma.$queryRawUnsafe(`
          SELECT q.id, q.quote_no, q.revision, q.customer_id, q.grand_total::float AS grand_total,
                 q.status, q.valid_until, q.quote_date, q.margin_pct::float AS margin_pct, q.owner_id,
                 c.name AS customer_name
          FROM crm_quotations q
          LEFT JOIN "Customer" c ON c.id = q.customer_id
          WHERE q.is_active = true
            ${effectiveOwner ? 'AND q.owner_id = $1' : ''}
        `, ...(effectiveOwner ? [effectiveOwner] : [])),
        prisma.$queryRawUnsafe(`
          SELECT a.*, u.name AS assigned_name
          FROM crm_activities a
          LEFT JOIN "User" u ON u.id = a.assigned_to
          WHERE a.is_active = true
            ${effectiveOwner ? 'AND a.assigned_to = $1' : ''}
          ORDER BY a.due_at ASC
        `, ...(effectiveOwner ? [effectiveOwner] : [])),
        prisma.$queryRawUnsafe(`
          SELECT id, cmp_no, customer_id, status, severity, defect_type, complaint_date, product_name
          FROM crm_complaints
          WHERE is_active = true
        `),
        prisma.$queryRawUnsafe(`
          SELECT status, count(*)::int AS cnt
          FROM crm_leads
          WHERE is_active = true
            ${effectiveOwner ? 'AND owner_id = $1' : ''}
          GROUP BY status
        `, ...(effectiveOwner ? [effectiveOwner] : [])),
        prisma.$queryRawUnsafe(`
          SELECT status, count(*)::int AS cnt
          FROM crm_enquiries
          WHERE is_active = true
          GROUP BY status
        `),
        prisma.$queryRawUnsafe(`
          SELECT
            COUNT(*) FILTER (WHERE type IN ('Sales Order'))::int AS live_so_count,
            COALESCE(SUM(grand_total) FILTER (WHERE type IN ('Sales Order')), 0)::float AS live_so_value,
            COUNT(*) FILTER (WHERE type = 'Quotation')::int AS live_quote_count,
            COALESCE(SUM(grand_total) FILTER (WHERE type = 'Quotation'), 0)::float AS live_quote_value,
            COUNT(*) FILTER (WHERE type IN ('Invoice', 'Tax Invoice', 'POS'))::int AS live_invoice_count,
            COALESCE(SUM(grand_total) FILTER (WHERE type IN ('Invoice', 'Tax Invoice', 'POS')), 0)::float AS live_invoice_value
          FROM customer_orders
          WHERE deleted_at IS NULL
        `),
        prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS cnt FROM "Supplier"`),
        fetchLiveCustomerMap(),
        prisma.$queryRawUnsafe(`SELECT value_json FROM crm_settings WHERE key = 'stages' LIMIT 1`),
        prisma.$queryRawUnsafe(`SELECT value_json FROM crm_settings WHERE key = 'alerts' LIMIT 1`),
      ]);

      const todayStr = toIsoDate(new Date());
      const expiringDays = num(alertsCfg?.[0]?.value_json?.quoteExpiringDays, 7);
      const expiringLimit = new Date();
      expiringLimit.setDate(expiringLimit.getDate() + expiringDays);
      const expiringLimitStr = toIsoDate(expiringLimit);

      const openOpps = opps.filter((o) => !['Won', 'Lost'].includes(o.stage));
      const wonOpps = opps.filter((o) => o.stage === 'Won');
      const lostOpps = opps.filter((o) => o.stage === 'Lost');

      const openPipeline = round2(openOpps.reduce((s, o) => s + num(o.value), 0));
      const weightedPipeline = round2(openOpps.reduce((s, o) => s + (num(o.value) * num(o.probability)) / 100, 0));
      const winDenom = wonOpps.length + lostOpps.length;
      const winRate = winDenom > 0 ? round2((wonOpps.length / winDenom) * 100) : null;

      const quotesAwaitingReply = quotes.filter((q) => q.status === 'Sent');
      const expiringQuotes = quotesAwaitingReply.filter((q) => {
        const vu = toIsoDate(q.valid_until);
        return vu && vu >= todayStr && vu <= expiringLimitStr;
      });
      const pendingApprovals = quotes.filter((q) => q.status === 'Pending approval');

      const openActivities = activities.filter((a) => a.status === 'Open');
      const followUpsDueToday = openActivities.filter((a) => toIsoDate(a.due_at) === todayStr);
      const overdueFollowUps = openActivities.filter((a) => toIsoDate(a.due_at) && toIsoDate(a.due_at) < todayStr);

      const openComplaints = complaints.filter((c) => c.status !== 'Closed');

      const stagesList = Array.isArray(stagesCfg?.[0]?.value_json) ? stagesCfg[0].value_json : [];
      const pipelineByStage = stagesList.map((st) => {
        const matched = opps.filter((o) => String(o.stage).toLowerCase() === String(st.key).toLowerCase());
        const value = round2(matched.reduce((s, o) => s + num(o.value), 0));
        return {
          stage: st.label || st.key,
          count: matched.length,
          value,
          weighted: round2((value * num(st.probability)) / 100),
          color: st.color || '#6366f1',
        };
      });

      const totalLeads = leadsCountRows.reduce((s, r) => s + num(r.cnt), 0);
      const totalEnquiries = enqCountRows.reduce((s, r) => s + num(r.cnt), 0);
      const erpSummary = erpSummaryRows[0] || {};
      const customersArr = [...customerMap.values()];
      const totalReceivables = round2(customersArr.reduce((s, c) => s + num(c.outstanding), 0));

      const funnel = [
        { stage: 'Leads', count: totalLeads },
        { stage: 'Enquiries', count: totalEnquiries },
        { stage: 'Quotations (CRM + ERP)', count: quotes.length + num(erpSummary.live_quote_count) },
        { stage: 'Sales Orders (ERP)', count: num(erpSummary.live_so_count) },
        { stage: 'Won Deals', count: wonOpps.length },
      ];

      // Monthly activity trend (last 6 months)
      const activityByType = ['Call', 'Visit', 'Meeting', 'Email', 'Task'].map((type) => ({
        type,
        count: activities.filter((a) => a.activity_type === type).length,
      }));

      // Additional live ERP analytics (read-only, zero double-counting of invoiced SOs)
      const [liveTopCustomers, liveOrderBreakdown, liveStateRows] = await Promise.all([
        prisma.$queryRawUnsafe(`
          SELECT c.id, c.name, c.gstin, c."creditLimit"::float AS credit_limit,
                 COUNT(o.id) FILTER (WHERE o.type IN ('Sales Order'))::int AS so_count,
                 COUNT(o.id) FILTER (WHERE o.type IN ('Invoice','Tax Invoice','POS'))::int AS inv_count,
                 COALESCE(SUM(o.grand_total) FILTER (WHERE o.type IN ('Invoice','Tax Invoice','POS')), 0)::float AS invoiced_val,
                 COALESCE(SUM(o.grand_total) FILTER (WHERE o.type = 'Sales Order'), 0)::float AS so_val,
                 COALESCE(ar.total_outstanding, 0)::float AS outstanding
          FROM "Customer" c
          LEFT JOIN customer_orders o ON o.customer_id = c.id AND o.deleted_at IS NULL
          LEFT JOIN v_aging_receivables ar ON UPPER(TRIM(ar.party_name)) = UPPER(TRIM(c.name))
          GROUP BY c.id, c.name, c.gstin, c."creditLimit", ar.total_outstanding
          ORDER BY GREATEST(
            COALESCE(SUM(o.grand_total) FILTER (WHERE o.type IN ('Invoice','Tax Invoice','POS')), 0),
            COALESCE(SUM(o.grand_total) FILTER (WHERE o.type = 'Sales Order'), 0)
          ) DESC, c.name ASC
          LIMIT 6
        `).catch(() => []),
        prisma.$queryRawUnsafe(`
          SELECT type, status, COUNT(*)::int AS count, COALESCE(SUM(grand_total), 0)::float AS value
          FROM customer_orders
          WHERE deleted_at IS NULL
          GROUP BY type, status
          ORDER BY value DESC
        `).catch(() => []),
        prisma.$queryRawUnsafe(`
          SELECT COALESCE(NULLIF(buyer_state_code,''), NULLIF(place_of_supply,''), 'Unspecified') AS state_code,
                 COALESCE(SUM(grand_total) FILTER (WHERE type IN ('Invoice','Tax Invoice','POS')), 0)::float AS invoiced_value,
                 COALESCE(SUM(grand_total) FILTER (WHERE type = 'Sales Order'), 0)::float AS so_value,
                 COUNT(*)::int AS doc_count
          FROM customer_orders
          WHERE deleted_at IS NULL AND type IN ('Sales Order','Invoice','Tax Invoice','POS')
          GROUP BY state_code
          ORDER BY invoiced_value DESC, so_value DESC
        `).catch(() => []),
      ]);

      const liveSalesByState = (liveStateRows || []).map((r) => ({
        state: stateNameFromGstin('', r.state_code),
        stateCode: r.state_code,
        invoicedValue: round2(num(r.invoiced_value)),
        soValue: round2(num(r.so_value)),
        value: round2(num(r.invoiced_value) > 0 ? num(r.invoiced_value) : num(r.so_value)),
        docCount: num(r.doc_count),
      }));

      res.json({
        scope: canSeeAll ? 'ALL' : 'OWN',
        kpis: {
          openPipeline,
          weightedPipeline,
          openOppCount: openOpps.length,
          quotesAwaitingReply: quotesAwaitingReply.length,
          pendingQuoteApprovals: pendingApprovals.length,
          expiringQuotesCount: expiringQuotes.length,
          followUpsDueToday: followUpsDueToday.length,
          overdueFollowUpsCount: overdueFollowUps.length,
          winRate,
          wonCount: wonOpps.length,
          lostCount: lostOpps.length,
          openComplaints: openComplaints.length,
        },
        liveErp: {
          customersCount: customersArr.length,
          suppliersCount: num(supplierCountRows?.[0]?.cnt),
          liveSalesOrdersCount: num(erpSummary.live_so_count),
          liveSalesOrdersValue: round2(num(erpSummary.live_so_value)),
          liveQuotationsCount: num(erpSummary.live_quote_count),
          liveQuotationsValue: round2(num(erpSummary.live_quote_value)),
          liveInvoicesCount: num(erpSummary.live_invoice_count),
          liveInvoicesValue: round2(num(erpSummary.live_invoice_value)),
          totalReceivables,
        },
        highlights: {
          overdueFollowUps: overdueFollowUps.slice(0, 10),
          dueToday: followUpsDueToday.slice(0, 10),
          expiringQuotes: expiringQuotes.slice(0, 10),
          recentComplaints: openComplaints.slice(0, 5),
          topCustomers: liveTopCustomers,
        },
        charts: {
          pipelineByStage,
          funnel,
          activityByType,
          liveSalesByState,
          liveOrderBreakdown: (liveOrderBreakdown || []).map((r) => ({
            label: `${r.type} · ${r.status}`,
            type: r.type,
            status: r.status,
            count: num(r.count),
            value: round2(num(r.value)),
          })),
        },
      });
    } catch (err) {
      next(err);
    }
  }

  // ─────────────────────── 2. LEADS ───────────────────────
  async listLeads(req, res, next) {
    try {
      await ensureReady();
      const {
        search, status, source, industry, rating, ownerId,
        city, state, country, flatNo, company, email, phone, address,
        systemFilter, withPin, today, sort, includeInactive,
      } = req.query;
      const where = [];
      const params = [];
      if (includeInactive !== 'true') where.push('l.is_active = true');
      if (status) { params.push(status); where.push(`l.status = $${params.length}`); }
      if (source) { params.push(source); where.push(`LOWER(COALESCE(l.source,'')) = LOWER($${params.length})`); }
      if (industry) { params.push(industry); where.push(`LOWER(COALESCE(l.industry,'')) = LOWER($${params.length})`); }
      if (rating) { params.push(rating); where.push(`LOWER(COALESCE(l.rating,'')) = LOWER($${params.length})`); }
      if (ownerId) { params.push(ownerId); where.push(`l.owner_id = $${params.length}`); }
      else if (!isSalesHeadOrAdmin(req.user?.role)) {
        params.push(getUserId(req));
        where.push(`l.owner_id = $${params.length}`);
      }
      if (city && String(city).trim()) { params.push(`%${String(city).trim()}%`); where.push(`COALESCE(l.city,'') ILIKE $${params.length}`); }
      if (state && String(state).trim()) { params.push(`%${String(state).trim()}%`); where.push(`COALESCE(l.state,'') ILIKE $${params.length}`); }
      if (country && String(country).trim()) { params.push(`%${String(country).trim()}%`); where.push(`COALESCE(l.country,'') ILIKE $${params.length}`); }
      if (flatNo && String(flatNo).trim()) { params.push(`%${String(flatNo).trim()}%`); where.push(`COALESCE(l.flat_no,'') ILIKE $${params.length}`); }
      if (company && String(company).trim()) { params.push(`%${String(company).trim()}%`); where.push(`l.company_name ILIKE $${params.length}`); }
      if (email && String(email).trim()) { params.push(`%${String(email).trim()}%`); where.push(`(COALESCE(l.email,'') ILIKE $${params.length} OR COALESCE(l.secondary_email,'') ILIKE $${params.length})`); }
      if (phone && String(phone).trim()) { params.push(`%${String(phone).trim()}%`); where.push(`(COALESCE(l.phone,'') ILIKE $${params.length} OR COALESCE(l.mobile,'') ILIKE $${params.length})`); }
      if (address && String(address).trim()) {
        params.push(`%${String(address).trim()}%`);
        const idx = params.length;
        where.push(`(COALESCE(l.address_line,'') ILIKE $${idx} OR COALESCE(l.street,'') ILIKE $${idx} OR COALESCE(l.city,'') ILIKE $${idx} OR COALESCE(l.state,'') ILIKE $${idx} OR COALESCE(l.zip_code,'') ILIKE $${idx})`);
      }
      if (withPin === 'true') where.push(`l.latitude IS NOT NULL AND l.longitude IS NOT NULL`);
      if (today === 'true') where.push(`l.next_follow_up = (NOW() AT TIME ZONE 'Asia/Kolkata')::date AND l.status NOT IN ('Converted','Dropped')`);
      if (systemFilter === 'activities') where.push(`(l.next_follow_up IS NOT NULL OR EXISTS (SELECT 1 FROM crm_activities a WHERE a.is_active = true AND a.related_type = 'Lead' AND a.related_id = l.id AND a.status = 'Open'))`);
      if (systemFilter === 'overdue') where.push(`l.next_follow_up < CURRENT_DATE AND l.status NOT IN ('Converted','Dropped')`);
      if (systemFilter === 'today') where.push(`l.next_follow_up = CURRENT_DATE AND l.status NOT IN ('Converted','Dropped')`);
      if (systemFilter === 'with_pin') where.push(`l.latitude IS NOT NULL AND l.longitude IS NOT NULL`);
      if (systemFilter === 'opt_out') where.push(`l.email_opt_out = true`);
      if (systemFilter === 'converted') where.push(`l.status = 'Converted'`);
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(l.lead_no ILIKE $${idx} OR l.company_name ILIKE $${idx} OR l.contact_person ILIKE $${idx} OR COALESCE(l.first_name,'') ILIKE $${idx} OR COALESCE(l.last_name,'') ILIKE $${idx} OR COALESCE(l.phone,'') ILIKE $${idx} OR COALESCE(l.mobile,'') ILIKE $${idx} OR COALESCE(l.email,'') ILIKE $${idx} OR COALESCE(l.city,'') ILIKE $${idx} OR COALESCE(l.address_line,'') ILIKE $${idx})`);
      }

      const sortMap = {
        newest: 'l.created_at DESC',
        oldest: 'l.created_at ASC',
        name_asc: 'LOWER(l.contact_person) ASC',
        name_desc: 'LOWER(l.contact_person) DESC',
        company_asc: 'LOWER(l.company_name) ASC',
        followup_asc: 'l.next_follow_up ASC NULLS LAST',
      };
      const orderBy = sortMap[sort] || 'l.created_at DESC';

      const sql = `
        SELECT l.*,
               l.annual_revenue::float AS annual_revenue,
               l.latitude::float AS latitude,
               l.longitude::float AS longitude,
               u.name AS owner_name,
               cu.name AS created_by_name,
               act.subject AS next_activity_subject,
               act.due_at AS next_activity_due_at,
               act.activity_type AS next_activity_type
        FROM crm_leads l
        LEFT JOIN "User" u ON u.id = l.owner_id
        LEFT JOIN "User" cu ON cu.id = l.created_by
        LEFT JOIN LATERAL (
          SELECT subject, due_at, activity_type
          FROM crm_activities a
          WHERE a.is_active = true AND a.status = 'Open'
            AND a.related_type = 'Lead' AND a.related_id = l.id
          ORDER BY a.due_at ASC
          LIMIT 1
        ) act ON true
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY ${orderBy}
      `;
      const rows = await queryCrmRowsWithRetry(sql, ...params);
      res.json(rows);
    } catch (err) {
      next(err);
    }
  }

  async getLeadById(req, res, next) {
    try {
      await ensureReady();
      const [row] = await prisma.$queryRawUnsafe(
        `SELECT l.*,
                l.annual_revenue::float AS annual_revenue,
                l.latitude::float AS latitude,
                l.longitude::float AS longitude,
                u.name AS owner_name,
                a.id AS converted_account_id,
                a.account_no AS converted_account_no
         FROM crm_leads l
         LEFT JOIN "User" u ON u.id = l.owner_id
         LEFT JOIN crm_accounts a ON a.customer_id = l.converted_customer_id AND l.converted_customer_id IS NOT NULL
         WHERE l.id = $1`,
        req.params.id
      );
      if (!row) return res.status(404).json({ message: 'Lead not found.' });
      res.json(row);
    } catch (err) {
      next(err);
    }
  }

  async createLead(req, res, next) {
    try {
      await ensureReady();
      const {
        companyName, contactPerson, leadImage, salutation, firstName, lastName,
        title, phone, mobile, fax, email, secondaryEmail, website, skypeId, twitter,
        noOfEmployees, annualRevenue, rating, emailOptOut,
        addressLine, flatNo, street, city, state, country, zipCode, latitude, longitude,
        industry, source, productInterest, ownerId, status,
        nextFollowUp, dropReason, notes, description,
      } = req.body;

      const resolvedName = composeFullName(salutation, firstName, lastName, contactPerson);
      if (!String(companyName || '').trim()) {
        return res.status(400).json({ message: 'Company name is required.' });
      }
      if (!resolvedName) {
        return res.status(400).json({ message: 'Last Name (or Contact Person) is required.' });
      }
      const cleanEm = cleanEmail(email);
      const cleanSecEm = cleanEmail(secondaryEmail);
      if (cleanEm && !EMAIL_RE.test(cleanEm)) {
        return res.status(400).json({ message: 'Invalid email format.' });
      }
      if (cleanSecEm && !EMAIL_RE.test(cleanSecEm)) {
        return res.status(400).json({ message: 'Invalid secondary email format.' });
      }
      const finalStatus = status && status !== '-None-' ? status : 'New';
      if (finalStatus === 'Dropped' && !dropReason) {
        return res.status(400).json({ message: 'Drop reason is required when status is Dropped.' });
      }

      const dupes = await prisma.$queryRawUnsafe(
        `SELECT lead_no, company_name FROM crm_leads WHERE is_active = true AND LOWER(TRIM(company_name)) = LOWER(TRIM($1)) LIMIT 3`,
        String(companyName)
      );

      const id = newId();
      const leadNo = await nextCrmNumber('LD');
      const finalOwner = optStr(ownerId) || getUserId(req);
      const followDate = toIsoDate(nextFollowUp);
      const cleanSal = salutation && salutation !== '-None-' ? optStr(salutation) : null;
      const cleanSrc = source && source !== '-None-' ? optStr(source) : 'Website';
      const cleanInd = industry && industry !== '-None-' ? optStr(industry) : 'Other';
      const cleanRat = rating && rating !== '-None-' ? optStr(rating) : null;
      const cleanDesc = optStr(description) || optStr(notes);

      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_leads (
          id, lead_no, company_name, contact_person, lead_image, salutation, first_name, last_name,
          title, phone, mobile, fax, email, secondary_email, website, skype_id, twitter,
          no_of_employees, annual_revenue, rating, email_opt_out,
          address_line, flat_no, street, city, state, country, zip_code, latitude, longitude,
          industry, source, product_interest, owner_id, status, next_follow_up,
          drop_reason, notes, description, created_by, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,
          $9,$10,$11,$12,$13,$14,$15,$16,$17,
          $18,$19,$20,$21,
          $22,$23,$24,$25,$26,$27,$28,$29,$30,
          $31,$32,$33,$34,$35,$36::date,
          $37,$38,$39,$40,$40
        )`,
        id, leadNo, String(companyName).trim(), resolvedName,
        promoteCrmUploadToRecordFolder(optStr(leadImage), 'leads', leadNo, 'image'),
        cleanSal, optStr(firstName), optStr(lastName) || resolvedName,
        optStr(title), optStr(phone), optStr(mobile), optStr(fax),
        cleanEm, cleanSecEm, optStr(website), optStr(skypeId),
        optStr(twitter) ? String(twitter).trim().replace(/^@+/, '') : null,
        optInt(noOfEmployees), optDec(annualRevenue), cleanRat, Boolean(emailOptOut),
        optStr(addressLine), optStr(flatNo), optStr(street), optStr(city), optStr(state),
        optStr(country) || 'India', optStr(zipCode), optDec(latitude), optDec(longitude),
        cleanInd, cleanSrc, optStr(productInterest), finalOwner, finalStatus, followDate,
        finalStatus === 'Dropped' ? optStr(dropReason) : null,
        cleanDesc, optStr(description) || cleanDesc,
        getUserId(req)
      );

      if (followDate && !['Converted', 'Dropped'].includes(finalStatus)) {
        const actNo = await nextCrmNumber('ACT');
        await prisma.$executeRawUnsafe(
          `INSERT INTO crm_activities (id, act_no, activity_type, related_type, related_id, related_label, subject, due_at, assigned_to, priority, status, created_by, updated_by)
           VALUES ($1,$2,'Call','Lead',$3,$4,$5,$6::timestamptz,$7,'Normal','Open',$8,$8)`,
          newId(), actNo, id, `${leadNo} · ${String(companyName).trim()}`,
          `Follow up with ${resolvedName}`,
          `${followDate}T10:00:00+05:30`, finalOwner, getUserId(req)
        );
      }

      await logCrmAudit(req, 'Lead', id, 'CREATE', `Created lead ${leadNo} (${String(companyName).trim()})`);
      const [created] = await prisma.$queryRawUnsafe(
        `SELECT l.*, l.annual_revenue::float AS annual_revenue, l.latitude::float AS latitude, l.longitude::float AS longitude, u.name AS owner_name
         FROM crm_leads l LEFT JOIN "User" u ON u.id = l.owner_id WHERE l.id = $1`,
        id
      );
      res.status(201).json({ ...created, duplicateWarning: dupes.length > 0 ? dupes : null });
    } catch (err) {
      next(err);
    }
  }

  async updateLead(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_leads WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Lead not found.' });

      const b = req.body || {};
      const isOnlyActiveToggle = Object.keys(b).length > 0 && Object.keys(b).every((k) => k === 'isActive');
      if (existing.status === 'Converted' && existing.converted_customer_id && !isOnlyActiveToggle) {
        return res.status(400).json({
          message: 'Converted leads are read-only history. Edit the linked Account, Contact, or Deal instead.',
        });
      }
      const nextStatus = b.status !== undefined ? (b.status && b.status !== '-None-' ? b.status : existing.status) : existing.status;
      if (nextStatus === 'Dropped' && !(b.dropReason || existing.drop_reason)) {
        return res.status(400).json({ message: 'Drop reason is required when dropping a lead.' });
      }
      if (b.email !== undefined && optStr(b.email) && !EMAIL_RE.test(cleanEmail(b.email))) {
        return res.status(400).json({ message: 'Invalid email format.' });
      }
      if (b.secondaryEmail !== undefined && optStr(b.secondaryEmail) && !EMAIL_RE.test(cleanEmail(b.secondaryEmail))) {
        return res.status(400).json({ message: 'Invalid secondary email format.' });
      }

      const nextSal = b.salutation !== undefined ? (b.salutation && b.salutation !== '-None-' ? optStr(b.salutation) : null) : existing.salutation;
      const nextFirst = b.firstName !== undefined ? optStr(b.firstName) : existing.first_name;
      const nextLast = b.lastName !== undefined ? optStr(b.lastName) : existing.last_name;
      const nextContact = (b.firstName !== undefined || b.lastName !== undefined || b.salutation !== undefined)
        ? composeFullName(nextSal, nextFirst, nextLast, b.contactPerson ?? existing.contact_person)
        : (b.contactPerson !== undefined ? String(b.contactPerson).trim() : existing.contact_person);
      const nextFollow = b.nextFollowUp !== undefined ? toIsoDate(b.nextFollowUp) : toIsoDate(existing.next_follow_up);
      const nextDesc = b.description !== undefined ? optStr(b.description) : (b.notes !== undefined ? optStr(b.notes) : existing.description);
      const nextNotes = b.notes !== undefined ? optStr(b.notes) : (b.description !== undefined ? optStr(b.description) : existing.notes);

      await prisma.$executeRawUnsafe(
        `UPDATE crm_leads SET
          company_name = $2, contact_person = $3, lead_image = $4, salutation = $5,
          first_name = $6, last_name = $7, title = $8, phone = $9, mobile = $10,
          fax = $11, email = $12, secondary_email = $13, website = $14, skype_id = $15,
          twitter = $16, no_of_employees = $17, annual_revenue = $18, rating = $19,
          email_opt_out = $20, address_line = $21, flat_no = $22, street = $23,
          city = $24, state = $25, country = $26, zip_code = $27,
          latitude = $28, longitude = $29, industry = $30, source = $31,
          product_interest = $32, owner_id = $33, status = $34, next_follow_up = $35::date,
          drop_reason = $36, notes = $37, description = $38, is_active = $39,
          updated_by = $40, updated_at = NOW()
         WHERE id = $1`,
        id,
        b.companyName !== undefined ? String(b.companyName).trim() : existing.company_name,
        nextContact || existing.contact_person,
        b.leadImage !== undefined
          ? promoteCrmUploadToRecordFolder(optStr(b.leadImage), 'leads', existing.lead_no, 'image')
          : existing.lead_image,
        nextSal, nextFirst, nextLast,
        b.title !== undefined ? optStr(b.title) : existing.title,
        b.phone !== undefined ? optStr(b.phone) : existing.phone,
        b.mobile !== undefined ? optStr(b.mobile) : existing.mobile,
        b.fax !== undefined ? optStr(b.fax) : existing.fax,
        b.email !== undefined ? cleanEmail(b.email) : existing.email,
        b.secondaryEmail !== undefined ? cleanEmail(b.secondaryEmail) : existing.secondary_email,
        b.website !== undefined ? optStr(b.website) : existing.website,
        b.skypeId !== undefined ? optStr(b.skypeId) : existing.skype_id,
        b.twitter !== undefined ? (optStr(b.twitter) ? String(b.twitter).trim().replace(/^@+/, '') : null) : existing.twitter,
        b.noOfEmployees !== undefined ? optInt(b.noOfEmployees) : existing.no_of_employees,
        b.annualRevenue !== undefined ? optDec(b.annualRevenue) : (existing.annual_revenue !== null ? num(existing.annual_revenue) : null),
        b.rating !== undefined ? (b.rating && b.rating !== '-None-' ? optStr(b.rating) : null) : existing.rating,
        b.emailOptOut !== undefined ? Boolean(b.emailOptOut) : Boolean(existing.email_opt_out),
        b.addressLine !== undefined ? optStr(b.addressLine) : existing.address_line,
        b.flatNo !== undefined ? optStr(b.flatNo) : existing.flat_no,
        b.street !== undefined ? optStr(b.street) : existing.street,
        b.city !== undefined ? optStr(b.city) : existing.city,
        b.state !== undefined ? optStr(b.state) : existing.state,
        b.country !== undefined ? (optStr(b.country) || 'India') : existing.country,
        b.zipCode !== undefined ? optStr(b.zipCode) : existing.zip_code,
        b.latitude !== undefined ? optDec(b.latitude) : (existing.latitude !== null ? num(existing.latitude) : null),
        b.longitude !== undefined ? optDec(b.longitude) : (existing.longitude !== null ? num(existing.longitude) : null),
        b.industry !== undefined ? (b.industry && b.industry !== '-None-' ? b.industry : existing.industry) : existing.industry,
        b.source !== undefined ? (b.source && b.source !== '-None-' ? b.source : existing.source) : existing.source,
        b.productInterest !== undefined ? optStr(b.productInterest) : existing.product_interest,
        b.ownerId !== undefined ? optStr(b.ownerId) : existing.owner_id,
        nextStatus,
        nextFollow,
        nextStatus === 'Dropped' ? optStr(b.dropReason || existing.drop_reason) : null,
        nextNotes,
        nextDesc,
        b.isActive !== undefined ? Boolean(b.isActive) : existing.is_active,
        getUserId(req)
      );

      const [updated] = await prisma.$queryRawUnsafe(
        `SELECT l.*, l.annual_revenue::float AS annual_revenue, l.latitude::float AS latitude, l.longitude::float AS longitude, u.name AS owner_name
         FROM crm_leads l LEFT JOIN "User" u ON u.id = l.owner_id WHERE l.id = $1`,
        id
      );
      const diffCount = await logFieldChanges(req, 'Lead', id, existing, updated, {
        company_name: 'Company',
        contact_person: 'Lead Name',
        title: 'Title',
        phone: 'Phone',
        mobile: 'Mobile',
        email: 'Email',
        secondary_email: 'Secondary Email',
        website: 'Website',
        source: 'Lead Source',
        status: 'Lead Status',
        industry: 'Industry',
        rating: 'Rating',
        annual_revenue: 'Annual Revenue',
        no_of_employees: 'No. of Employees',
        city: 'City',
        state: 'State',
        address_line: 'Address',
        zip_code: 'Zip Code',
        product_interest: 'Product Interest',
        next_follow_up: 'Next Follow-up',
        owner_id: 'Lead Owner',
        description: 'Description',
        notes: 'Notes',
      });
      if (diffCount === 0) {
        await logCrmAudit(req, 'Lead', id, 'UPDATE', `Updated lead ${existing.lead_no} (status: ${nextStatus})`);
      }

      // Cross-record FK sync: propagate Lead edits to linked Contact, Customer, Account, Deals & Meeting participants
      if (updated) {
        await prisma.$executeRawUnsafe(
          `UPDATE crm_contacts SET
             name = $2, first_name = COALESCE($3, first_name), last_name = COALESCE($4, last_name),
             salutation = COALESCE($5, salutation), title = COALESCE($6, title),
             phone = $7, mobile = $8, email = $9, secondary_email = $10,
             contact_image = COALESCE($11, contact_image),
             mailing_address = COALESCE($12, mailing_address),
             mailing_city = COALESCE($13, mailing_city),
             mailing_state = COALESCE($14, mailing_state),
             mailing_zip = COALESCE($15, mailing_zip),
             lead_id = COALESCE(lead_id, $1),
             updated_at = NOW()
           WHERE lead_id = $1 OR ($16::text IS NOT NULL AND id = $16)`,
          id,
          updated.contact_person,
          updated.first_name,
          updated.last_name,
          updated.salutation,
          updated.title,
          updated.phone,
          updated.mobile,
          updated.email,
          updated.secondary_email,
          updated.lead_image,
          updated.address_line,
          updated.city,
          updated.state,
          updated.zip_code,
          updated.converted_contact_id || null
        ).catch(() => {});

        if (updated.converted_customer_id) {
          await prisma.customer.update({
            where: { id: updated.converted_customer_id },
            data: {
              name: updated.company_name || undefined,
              contactPerson: updated.contact_person || undefined,
              phone: updated.phone || updated.mobile || null,
              email: updated.email || null,
              address: updated.address_line || undefined,
            },
          }).catch(() => {});
          await prisma.$executeRawUnsafe(
            `UPDATE crm_accounts SET
               account_name = COALESCE(NULLIF($2,''), account_name),
               phone = COALESCE($3, phone),
               website = COALESCE($4, website),
               updated_at = NOW()
             WHERE customer_id = $1`,
            updated.converted_customer_id,
            updated.company_name,
            updated.phone || updated.mobile || null,
            updated.website
          ).catch(() => {});
        }

        await prisma.$executeRawUnsafe(
          `UPDATE crm_opportunities SET
             contact_name = COALESCE(NULLIF($2,''), contact_name),
             account_name = COALESCE(NULLIF($3,''), account_name),
             updated_at = NOW()
           WHERE lead_id = $1`,
          id,
          updated.contact_person,
          updated.company_name
        ).catch(() => {});

        // Sync updated email/name into any Meeting participants JSON referencing this Lead or its converted Contact
        const linkedCtRows = await prisma.$queryRawUnsafe(
          `SELECT id FROM crm_contacts WHERE lead_id = $1 OR ($2::text IS NOT NULL AND id = $2)`,
          id,
          updated.converted_contact_id || null
        ).catch(() => []);
        const syncIds = [id, ...linkedCtRows.map((x) => x.id)];
        if (updated.email || updated.contact_person) {
          await prisma.$executeRawUnsafe(
            `UPDATE crm_meetings m SET
               participants = COALESCE((
                 SELECT jsonb_agg(
                   CASE WHEN (p->>'id') = ANY($1::text[])
                     THEN p || jsonb_build_object('email', COALESCE($2, p->>'email'), 'name', COALESCE($3, p->>'name'))
                     ELSE p
                   END
                 )
                 FROM jsonb_array_elements(COALESCE(m.participants, '[]'::jsonb)) AS p
               ), '[]'::jsonb),
               updated_at = NOW()
             WHERE EXISTS (
               SELECT 1 FROM jsonb_array_elements(COALESCE(m.participants, '[]'::jsonb)) AS p
               WHERE (p->>'id') = ANY($1::text[])
             )`,
            syncIds,
            updated.email || null,
            updated.contact_person || null
          ).catch(() => {});
        }
      }
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }

  async deactivateLead(req, res, next) {
    try {
      await ensureReady();
      await prisma.$executeRawUnsafe(
        `UPDATE crm_leads SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`,
        req.params.id, getUserId(req)
      );
      await logCrmAudit(req, 'Lead', req.params.id, 'DELETE', 'Soft-deleted lead');
      res.json({ ok: true });
    } catch (err) { next(err); }
  }

  async convertLead(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [lead] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_leads WHERE id = $1`, id);
      if (!lead) return res.status(404).json({ message: 'Lead not found.' });
      if (lead.status === 'Converted' && lead.converted_customer_id) {
        return res.status(400).json({ message: 'Lead is already converted.' });
      }

      const { existingCustomerId, existingAccountId, opportunityTitle, estimatedValue, expectedClose, productGroup } = req.body || {};
      const fullAddress = lead.address_line || [lead.flat_no, lead.street, lead.city, lead.state, lead.zip_code, lead.country].filter(Boolean).join(', ') || null;

      let selectedAccount = null;
      if (existingAccountId) {
        const [acc] = await prisma.$queryRawUnsafe(
          `SELECT id, account_no, account_name, customer_id FROM crm_accounts WHERE id = $1 LIMIT 1`,
          existingAccountId
        ).catch(() => []);
        if (!acc) return res.status(404).json({ message: 'Selected CRM Account not found.' });
        selectedAccount = acc;
      }

      let customerId = selectedAccount?.customer_id || existingCustomerId || null;
      if (!customerId) {
        const matchName = selectedAccount?.account_name || lead.company_name;
        const matched = await prisma.$queryRawUnsafe(
          `SELECT id FROM "Customer" WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1`,
          matchName
        );
        if (matched[0]) {
          customerId = matched[0].id;
        } else {
          const createdCust = await prisma.customer.create({
            data: {
              name: matchName,
              contactPerson: lead.contact_person,
              phone: lead.phone || lead.mobile || null,
              email: lead.email || null,
              address: fullAddress,
              customerType: 'B2B',
              status: 'ACTIVE',
              addedBy: getUserId(req),
            },
          });
          customerId = createdCust.id;
        }
      }

      const [existingProf] = await prisma.$queryRawUnsafe(
        `SELECT customer_id FROM crm_customer_profiles WHERE customer_id = $1`,
        customerId
      );
      if (!existingProf) {
        const cusCode = await nextCrmNumber('CUS');
        await prisma.$executeRawUnsafe(
          `INSERT INTO crm_customer_profiles (customer_id, customer_code, crm_status, region, industry, owner_id, created_by, updated_by)
           VALUES ($1,$2,'Active',$3,$4,$5,$6,$6)`,
          customerId, cusCode, lead.state || null, lead.industry || null, lead.owner_id || getUserId(req), getUserId(req)
        );
      }

      // Auto-find, link selected, or auto-create CRM Account (Zoho-style: Lead -> Account + Contact + Deal)
      let matchingAcc = selectedAccount;
      if (matchingAcc && !matchingAcc.customer_id && customerId) {
        await prisma.$executeRawUnsafe(
          `UPDATE crm_accounts SET customer_id = $2, updated_by = $3, updated_at = NOW()
           WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM crm_accounts WHERE customer_id = $2 AND id <> $1)`,
          matchingAcc.id, customerId, getUserId(req)
        ).catch(() => {});
        matchingAcc = { ...matchingAcc, customer_id: customerId };
      }
      if (!matchingAcc) {
        [matchingAcc] = await prisma.$queryRawUnsafe(
          `SELECT id, account_no, account_name FROM crm_accounts WHERE customer_id = $1 AND is_active = true LIMIT 1`,
          customerId
        ).catch(() => []);
      }
      if (!matchingAcc) {
        const newAccId = newId();
        const newAccNo = await nextCrmNumber('ACC');
        await prisma.$executeRawUnsafe(
          `INSERT INTO crm_accounts (
            id, account_no, customer_id, account_image, owner_id, account_name, account_number,
            account_type, industry, annual_revenue, rating, phone, fax, website, employees,
            billing_address, billing_flat_no, billing_street, billing_city, billing_state,
            billing_country, billing_zip, billing_lat, billing_lng,
            shipping_address, shipping_flat_no, shipping_street, shipping_city, shipping_state,
            shipping_country, shipping_zip, shipping_lat, shipping_lng,
            description, created_by, updated_by
          ) VALUES (
            $1,$2,$3,$4,$5,$6,$7,
            'Customer',$8,$9,$10,$11,$12,$13,$14,
            $15,$16,$17,$18,$19,
            $20,$21,$22,$23,
            $15,$16,$17,$18,$19,
            $20,$21,$22,$23,
            $24,$25,$25
          ) ON CONFLICT (customer_id) WHERE customer_id IS NOT NULL DO NOTHING`,
          newAccId, newAccNo, customerId, lead.lead_image || null,
          lead.owner_id || getUserId(req), lead.company_name, newAccNo,
          lead.industry || null,
          lead.annual_revenue !== null && lead.annual_revenue !== undefined ? num(lead.annual_revenue) : null,
          lead.rating || null,
          lead.phone || lead.mobile || null, lead.fax || null, lead.website || null,
          lead.no_of_employees !== null && lead.no_of_employees !== undefined ? optInt(lead.no_of_employees) : null,
          fullAddress, lead.flat_no || null, lead.street || null, lead.city || null, lead.state || null,
          lead.country || 'India', lead.zip_code || null,
          lead.latitude !== null && lead.latitude !== undefined ? num(lead.latitude) : null,
          lead.longitude !== null && lead.longitude !== undefined ? num(lead.longitude) : null,
          lead.description || lead.notes || `Converted from ${lead.lead_no}`,
          getUserId(req)
        );
        [matchingAcc] = await prisma.$queryRawUnsafe(
          `SELECT id, account_no, account_name FROM crm_accounts WHERE customer_id = $1 LIMIT 1`,
          customerId
        ).catch(() => []);
      }
      const resolvedAccId = matchingAcc?.id || null;
      const resolvedAccNo = matchingAcc?.account_no || null;
      const resolvedAccName = matchingAcc?.account_name || lead.company_name || null;

      // Create full standalone CRM Contact carrying over all Lead fields, FK links & map pin
      const cntNo = await nextCrmNumber('CNT');
      const contactId = newId();
      const [existingPrimary] = await prisma.$queryRawUnsafe(
        `SELECT id FROM crm_contacts
         WHERE is_active = true AND is_primary = true
           AND (($1::text IS NOT NULL AND account_id = $1) OR ($2::text IS NOT NULL AND customer_id = $2))
         LIMIT 1`,
        resolvedAccId, customerId
      ).catch(() => []);
      const shouldBePrimary = !existingPrimary;
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_contacts (
          id, contact_no, customer_id, account_id, lead_id, name, role, phone, mobile, fax, email, secondary_email,
          skype_id, twitter, email_opt_out, contact_image, owner_id, lead_source,
          salutation, first_name, last_name, title,
          mailing_address, mailing_flat_no, mailing_street, mailing_city, mailing_state,
          mailing_country, mailing_zip, mailing_lat, mailing_lng,
          is_primary, notes, description, created_by, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$34,$7,$8,$9,$10,$11,
          $12,$13,$14,$15,$16,$17,
          $18,$19,$20,$21,
          $22,$23,$24,$25,$26,
          $27,$28,$29,$30,
          $35,$31,$32,$33,$33
        )`,
        contactId, cntNo, customerId, resolvedAccId, lead.id, lead.contact_person,
        lead.phone || null, lead.mobile || null, lead.fax || null, lead.email || null, lead.secondary_email || null,
        lead.skype_id || null, lead.twitter || null, Boolean(lead.email_opt_out), lead.lead_image || null,
        lead.owner_id || getUserId(req), lead.source || null,
        lead.salutation || null, lead.first_name || null, lead.last_name || lead.contact_person, lead.title || null,
        fullAddress, lead.flat_no || null, lead.street || null, lead.city || null, lead.state || null,
        lead.country || 'India', lead.zip_code || null,
        lead.latitude !== null ? num(lead.latitude) : null,
        lead.longitude !== null ? num(lead.longitude) : null,
        `Converted from ${lead.lead_no}`, lead.description || lead.notes || null, getUserId(req),
        shouldBePrimary ? 'Primary Contact' : (lead.title || 'Contact'),
        shouldBePrimary
      );

      // Create Opportunity from Lead (linked to Account, Contact & Lead FKs)
      const oppId = newId();
      const oppNo = await nextCrmNumber('OPP');
      const prob = await getStageProbability('Qualification');
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_opportunities (
          id, opp_no, customer_id, account_id, account_name, contact_id, contact_name, lead_id, title, value, stage, probability,
          expected_close, owner_id, region, product_group, notes, created_by, updated_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'Qualification',$11,$12::date,$13,$14,$15,$16,$17,$17)`,
        oppId, oppNo, customerId, resolvedAccId, resolvedAccName, contactId, lead.contact_person || null, lead.id,
        opportunityTitle || `${lead.company_name} — ${lead.product_interest || 'New Opportunity'}`,
        num(estimatedValue, 0),
        prob,
        toIsoDate(expectedClose) || null,
        lead.owner_id || getUserId(req),
        lead.state || null,
        productGroup || lead.product_interest || null,
        `Converted from ${lead.lead_no}`,
        getUserId(req)
      );

      await prisma.$executeRawUnsafe(
        `UPDATE crm_leads SET status = 'Converted', converted_customer_id = $2, converted_contact_id = $3, converted_opportunity_id = $4,
         converted_at = NOW(), updated_by = $5, updated_at = NOW() WHERE id = $1`,
        id, customerId, contactId, oppId, getUserId(req)
      );

      await logCrmAudit(req, 'Lead', id, 'CONVERT', `Converted ${lead.lead_no} -> Account ${resolvedAccNo || customerId}, Contact ${cntNo} & Opportunity ${oppNo}`);
      res.json({ ok: true, customerId, accountId: resolvedAccId, accountNo: resolvedAccNo, contactId, contactNo: cntNo, opportunityId: oppId, oppNo });
    } catch (err) {
      next(err);
    }
  }

  // ─────────────────────── 2B. STANDALONE CRM CONTACTS ───────────────────────
  async listContacts(req, res, next) {
    try {
      await ensureReady();
      const {
        search, ownerId, customerId, vendorId, leadSource, accountName, vendorName,
        assistant, asstPhone, contactName, department, email,
        mailingCity, mailingState, mailingCountry, title, phone,
        systemFilter, withPin, sort, includeInactive,
      } = req.query;

      const where = [];
      const params = [];
      if (includeInactive !== 'true') where.push('ct.is_active = true');
      if (ownerId) { params.push(ownerId); where.push(`ct.owner_id = $${params.length}`); }
      if (customerId) { params.push(customerId); where.push(`ct.customer_id = $${params.length}`); }
      if (vendorId) { params.push(vendorId); where.push(`ct.vendor_id = $${params.length}`); }
      if (leadSource) { params.push(leadSource); where.push(`LOWER(COALESCE(ct.lead_source,'')) = LOWER($${params.length})`); }
      if (accountName && String(accountName).trim()) { params.push(`%${String(accountName).trim()}%`); where.push(`(COALESCE(a.account_name,'') ILIKE $${params.length} OR COALESCE(c.name,'') ILIKE $${params.length})`); }
      if (vendorName && String(vendorName).trim()) { params.push(`%${String(vendorName).trim()}%`); where.push(`(COALESCE(s.name,'') ILIKE $${params.length} OR COALESCE(ct.vendor_name,'') ILIKE $${params.length})`); }
      if (assistant && String(assistant).trim()) { params.push(`%${String(assistant).trim()}%`); where.push(`COALESCE(ct.assistant,'') ILIKE $${params.length}`); }
      if (asstPhone && String(asstPhone).trim()) { params.push(`%${String(asstPhone).trim()}%`); where.push(`COALESCE(ct.asst_phone,'') ILIKE $${params.length}`); }
      if (contactName && String(contactName).trim()) { params.push(`%${String(contactName).trim()}%`); where.push(`ct.name ILIKE $${params.length}`); }
      if (department && String(department).trim()) { params.push(`%${String(department).trim()}%`); where.push(`COALESCE(ct.department,'') ILIKE $${params.length}`); }
      if (title && String(title).trim()) { params.push(`%${String(title).trim()}%`); where.push(`COALESCE(ct.title,'') ILIKE $${params.length}`); }
      if (email && String(email).trim()) { params.push(`%${String(email).trim()}%`); where.push(`(COALESCE(ct.email,'') ILIKE $${params.length} OR COALESCE(ct.secondary_email,'') ILIKE $${params.length})`); }
      if (phone && String(phone).trim()) { params.push(`%${String(phone).trim()}%`); where.push(`(COALESCE(ct.phone,'') ILIKE $${params.length} OR COALESCE(ct.mobile,'') ILIKE $${params.length} OR COALESCE(ct.other_phone,'') ILIKE $${params.length} OR COALESCE(ct.home_phone,'') ILIKE $${params.length})`); }
      if (mailingCity && String(mailingCity).trim()) { params.push(`%${String(mailingCity).trim()}%`); where.push(`COALESCE(ct.mailing_city,'') ILIKE $${params.length}`); }
      if (mailingState && String(mailingState).trim()) { params.push(`%${String(mailingState).trim()}%`); where.push(`COALESCE(ct.mailing_state,'') ILIKE $${params.length}`); }
      if (mailingCountry && String(mailingCountry).trim()) { params.push(`%${String(mailingCountry).trim()}%`); where.push(`COALESCE(ct.mailing_country,'') ILIKE $${params.length}`); }
      if (withPin === 'true') where.push(`((ct.mailing_lat IS NOT NULL AND ct.mailing_lng IS NOT NULL) OR (ct.other_lat IS NOT NULL AND ct.other_lng IS NOT NULL))`);
      if (systemFilter === 'activities') where.push(`EXISTS (SELECT 1 FROM crm_activities a WHERE a.is_active = true AND a.status = 'Open' AND ((a.related_type = 'Contact' AND a.related_id = ct.id) OR (ct.customer_id IS NOT NULL AND a.related_type = 'Customer' AND a.related_id = ct.customer_id)))`);
      if (systemFilter === 'with_pin') where.push(`((ct.mailing_lat IS NOT NULL AND ct.mailing_lng IS NOT NULL) OR (ct.other_lat IS NOT NULL AND ct.other_lng IS NOT NULL))`);
      if (systemFilter === 'opt_out') where.push(`ct.email_opt_out = true`);
      if (systemFilter === 'has_account') where.push(`(ct.account_id IS NOT NULL OR ct.customer_id IS NOT NULL)`);
      if (systemFilter === 'has_vendor') where.push(`ct.vendor_id IS NOT NULL`);
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(COALESCE(ct.contact_no,'') ILIKE $${idx} OR ct.name ILIKE $${idx} OR COALESCE(ct.first_name,'') ILIKE $${idx} OR COALESCE(ct.last_name,'') ILIKE $${idx} OR COALESCE(a.account_name,'') ILIKE $${idx} OR COALESCE(c.name,'') ILIKE $${idx} OR COALESCE(s.name,'') ILIKE $${idx} OR COALESCE(ct.vendor_name,'') ILIKE $${idx} OR COALESCE(ct.email,'') ILIKE $${idx} OR COALESCE(ct.phone,'') ILIKE $${idx} OR COALESCE(ct.mobile,'') ILIKE $${idx} OR COALESCE(ct.mailing_address,'') ILIKE $${idx})`);
      }

      const sortMap = {
        newest: 'ct.created_at DESC',
        oldest: 'ct.created_at ASC',
        name_asc: 'LOWER(ct.name) ASC',
        name_desc: 'LOWER(ct.name) DESC',
        account_asc: 'LOWER(COALESCE(NULLIF(a.account_name,\'\'), c.name, \'\')) ASC, LOWER(ct.name) ASC',
      };
      const orderBy = sortMap[sort] || 'ct.created_at DESC';

      const rows = await queryCrmRowsWithRetry(`
        SELECT ct.*,
               ct.mailing_lat::float AS mailing_lat,
               ct.mailing_lng::float AS mailing_lng,
               ct.other_lat::float AS other_lat,
               ct.other_lng::float AS other_lng,
               COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), '') AS account_name,
               a.account_no AS account_no,
               COALESCE(s.name, ct.vendor_name) AS resolved_vendor_name,
               u.name AS owner_name,
               rt.name AS reporting_to_name,
               act.subject AS next_activity_subject,
               act.due_at AS next_activity_due_at,
               act.activity_type AS next_activity_type
        FROM crm_contacts ct
        LEFT JOIN crm_accounts a ON a.id = ct.account_id
        LEFT JOIN "Customer" c ON c.id = ct.customer_id
        LEFT JOIN "Supplier" s ON s.id = ct.vendor_id
        LEFT JOIN "User" u ON u.id = ct.owner_id
        LEFT JOIN crm_contacts rt ON rt.id = ct.reporting_to
        LEFT JOIN LATERAL (
          SELECT subject, due_at, activity_type
          FROM crm_activities a
          WHERE a.is_active = true AND a.status = 'Open'
            AND ((a.related_type = 'Contact' AND a.related_id = ct.id)
              OR (ct.customer_id IS NOT NULL AND a.related_type = 'Customer' AND a.related_id = ct.customer_id))
          ORDER BY a.due_at ASC
          LIMIT 1
        ) act ON true
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY ${orderBy}
      `, ...params);

      res.json(rows);
    } catch (err) {
      next(err);
    }
  }

  async getContactById(req, res, next) {
    try {
      await ensureReady();
      const [row] = await prisma.$queryRawUnsafe(`
        SELECT ct.*,
               ct.mailing_lat::float AS mailing_lat,
               ct.mailing_lng::float AS mailing_lng,
               ct.other_lat::float AS other_lat,
               ct.other_lng::float AS other_lng,
               COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), '') AS account_name,
               a.account_no AS account_no,
               COALESCE(s.name, ct.vendor_name) AS resolved_vendor_name,
               u.name AS owner_name,
               rt.name AS reporting_to_name
        FROM crm_contacts ct
        LEFT JOIN crm_accounts a ON a.id = ct.account_id
        LEFT JOIN "Customer" c ON c.id = ct.customer_id
        LEFT JOIN "Supplier" s ON s.id = ct.vendor_id
        LEFT JOIN "User" u ON u.id = ct.owner_id
        LEFT JOIN crm_contacts rt ON rt.id = ct.reporting_to
        WHERE ct.id = $1
      `, req.params.id);
      if (!row) return res.status(404).json({ message: 'Contact not found.' });
      res.json(row);
    } catch (err) { next(err); }
  }

  async createContactStandalone(req, res, next) {
    try {
      await ensureReady();
      const b = req.body;
      const resolvedName = composeFullName(b.salutation, b.firstName, b.lastName, b.name);
      if (!resolvedName) {
        return res.status(400).json({ message: 'Last Name (or Contact Name) is required.' });
      }
      const cleanEm = cleanEmail(b.email);
      const cleanSecEm = cleanEmail(b.secondaryEmail);
      if (cleanEm && !EMAIL_RE.test(cleanEm)) {
        return res.status(400).json({ message: 'Invalid email format.' });
      }
      if (cleanSecEm && !EMAIL_RE.test(cleanSecEm)) {
        return res.status(400).json({ message: 'Invalid secondary email format.' });
      }

      const id = newId();
      const contactNo = await nextCrmNumber('CNT');
      const cleanSal = b.salutation && b.salutation !== '-None-' ? optStr(b.salutation) : null;
      const cleanSrc = b.leadSource && b.leadSource !== '-None-' ? optStr(b.leadSource) : null;
      const finalOwner = optStr(b.ownerId) || getUserId(req);

      let resolvedAccountId = optStr(b.accountId);
      let resolvedCustomerId = optStr(b.customerId);
      if (resolvedAccountId && !resolvedCustomerId) {
        const [acc] = await prisma.$queryRawUnsafe(
          `SELECT customer_id FROM crm_accounts WHERE id = $1 LIMIT 1`,
          resolvedAccountId
        ).catch(() => []);
        if (acc?.customer_id) resolvedCustomerId = acc.customer_id;
      } else if (!resolvedAccountId && resolvedCustomerId) {
        const [acc] = await prisma.$queryRawUnsafe(
          `SELECT id FROM crm_accounts WHERE customer_id = $1 AND is_active = true LIMIT 1`,
          resolvedCustomerId
        ).catch(() => []);
        if (acc?.id) resolvedAccountId = acc.id;
      }

      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_contacts (
          id, contact_no, customer_id, account_id, name, role, contact_image, owner_id, lead_source,
          salutation, first_name, last_name, vendor_id, vendor_name, title, department,
          email, phone, other_phone, home_phone, mobile, fax, dob, assistant, asst_phone,
          email_opt_out, skype_id, secondary_email, twitter, reporting_to,
          mailing_address, mailing_flat_no, mailing_street, mailing_city, mailing_state,
          mailing_country, mailing_zip, mailing_lat, mailing_lng,
          other_address, other_flat_no, other_street, other_city, other_state,
          other_country, other_zip, other_lat, other_lng,
          is_primary, notes, description, created_by, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,$8,$9,
          $10,$11,$12,$13,$14,$15,$16,
          $17,$18,$19,$20,$21,$22,$23::date,$24,$25,
          $26,$27,$28,$29,$30,
          $31,$32,$33,$34,$35,
          $36,$37,$38,$39,
          $40,$41,$42,$43,$44,
          $45,$46,$47,$48,
          $49,$50,$51,$52,$52
        )`,
        id, contactNo, resolvedCustomerId, resolvedAccountId, resolvedName, optStr(b.title) || optStr(b.role),
        promoteCrmUploadToRecordFolder(optStr(b.contactImage), 'contacts', contactNo, 'image'), finalOwner, cleanSrc,
        cleanSal, optStr(b.firstName), optStr(b.lastName) || resolvedName,
        optStr(b.vendorId), optStr(b.vendorName), optStr(b.title), optStr(b.department),
        cleanEm, optStr(b.phone), optStr(b.otherPhone), optStr(b.homePhone), optStr(b.mobile),
        optStr(b.fax), toIsoDate(b.dob), optStr(b.assistant), optStr(b.asstPhone),
        Boolean(b.emailOptOut), optStr(b.skypeId), cleanSecEm,
        optStr(b.twitter) ? String(b.twitter).trim().replace(/^@+/, '') : null,
        optStr(b.reportingTo),
        optStr(b.mailingAddress), optStr(b.mailingFlatNo), optStr(b.mailingStreet), optStr(b.mailingCity), optStr(b.mailingState),
        optStr(b.mailingCountry) || 'India', optStr(b.mailingZip), optDec(b.mailingLat), optDec(b.mailingLng),
        optStr(b.otherAddress), optStr(b.otherFlatNo), optStr(b.otherStreet), optStr(b.otherCity), optStr(b.otherState),
        optStr(b.otherCountry), optStr(b.otherZip), optDec(b.otherLat), optDec(b.otherLng),
        Boolean(b.isPrimary), optStr(b.description) || optStr(b.notes), optStr(b.description) || optStr(b.notes),
        getUserId(req)
      );

      if (Boolean(b.isPrimary) && (resolvedAccountId || resolvedCustomerId)) {
        await prisma.$executeRawUnsafe(
          `UPDATE crm_contacts SET is_primary = false, updated_at = NOW()
           WHERE id <> $1 AND is_active = true AND is_primary = true
             AND (($2::text IS NOT NULL AND account_id = $2) OR ($3::text IS NOT NULL AND customer_id = $3))`,
          id, resolvedAccountId || null, resolvedCustomerId || null
        ).catch(() => {});
        if (resolvedCustomerId) {
          await prisma.customer.update({
            where: { id: resolvedCustomerId },
            data: {
              contactPerson: resolvedName || undefined,
              phone: optStr(b.phone) || optStr(b.mobile) || null,
              email: cleanEm || null,
            },
          }).catch(() => {});
        }
      }

      await logCrmAudit(req, 'Contact', id, 'CREATE', `Created contact ${contactNo} (${resolvedName})`);
      const [created] = await prisma.$queryRawUnsafe(
        `SELECT ct.*, ct.mailing_lat::float AS mailing_lat, ct.mailing_lng::float AS mailing_lng,
                ct.other_lat::float AS other_lat, ct.other_lng::float AS other_lng,
                COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), '') AS account_name,
                a.account_no AS account_no,
                COALESCE(s.name, ct.vendor_name) AS resolved_vendor_name,
                u.name AS owner_name, rt.name AS reporting_to_name
         FROM crm_contacts ct
         LEFT JOIN crm_accounts a ON a.id = ct.account_id
         LEFT JOIN "Customer" c ON c.id = ct.customer_id
         LEFT JOIN "Supplier" s ON s.id = ct.vendor_id
         LEFT JOIN "User" u ON u.id = ct.owner_id
         LEFT JOIN crm_contacts rt ON rt.id = ct.reporting_to
         WHERE ct.id = $1`,
        id
      );
      res.status(201).json(created);
    } catch (err) { next(err); }
  }

  async updateContactStandalone(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_contacts WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Contact not found.' });

      const b = req.body;
      if (b.email !== undefined && optStr(b.email) && !EMAIL_RE.test(cleanEmail(b.email))) {
        return res.status(400).json({ message: 'Invalid email format.' });
      }
      if (b.secondaryEmail !== undefined && optStr(b.secondaryEmail) && !EMAIL_RE.test(cleanEmail(b.secondaryEmail))) {
        return res.status(400).json({ message: 'Invalid secondary email format.' });
      }

      const nextSal = b.salutation !== undefined ? (b.salutation && b.salutation !== '-None-' ? optStr(b.salutation) : null) : existing.salutation;
      const nextFirst = b.firstName !== undefined ? optStr(b.firstName) : existing.first_name;
      const nextLast = b.lastName !== undefined ? optStr(b.lastName) : existing.last_name;
      const nextName = (b.firstName !== undefined || b.lastName !== undefined || b.salutation !== undefined)
        ? composeFullName(nextSal, nextFirst, nextLast, b.name ?? existing.name)
        : (b.name !== undefined ? String(b.name).trim() : existing.name);
      const nextDesc = b.description !== undefined ? optStr(b.description) : (b.notes !== undefined ? optStr(b.notes) : existing.description);

      let resolvedAccountId = b.accountId !== undefined ? optStr(b.accountId) : existing.account_id;
      let resolvedCustomerId = b.customerId !== undefined ? optStr(b.customerId) : existing.customer_id;
      if (b.accountId !== undefined && resolvedAccountId && b.customerId === undefined) {
        const [acc] = await prisma.$queryRawUnsafe(
          `SELECT customer_id FROM crm_accounts WHERE id = $1 LIMIT 1`,
          resolvedAccountId
        ).catch(() => []);
        if (acc?.customer_id) resolvedCustomerId = acc.customer_id;
      } else if (b.customerId !== undefined && resolvedCustomerId && b.accountId === undefined) {
        const [acc] = await prisma.$queryRawUnsafe(
          `SELECT id FROM crm_accounts WHERE customer_id = $1 AND is_active = true LIMIT 1`,
          resolvedCustomerId
        ).catch(() => []);
        if (acc?.id) resolvedAccountId = acc.id;
      } else if (!resolvedAccountId && resolvedCustomerId) {
        const [acc] = await prisma.$queryRawUnsafe(
          `SELECT id FROM crm_accounts WHERE customer_id = $1 AND is_active = true LIMIT 1`,
          resolvedCustomerId
        ).catch(() => []);
        if (acc?.id) resolvedAccountId = acc.id;
      }

      await prisma.$executeRawUnsafe(
        `UPDATE crm_contacts SET
          customer_id = $2, account_id = $3, name = $4, role = $5, contact_image = $6, owner_id = $7,
          lead_source = $8, salutation = $9, first_name = $10, last_name = $11,
          vendor_id = $12, vendor_name = $13, title = $14, department = $15,
          email = $16, phone = $17, other_phone = $18, home_phone = $19, mobile = $20,
          fax = $21, dob = $22::date, assistant = $23, asst_phone = $24,
          email_opt_out = $25, skype_id = $26, secondary_email = $27, twitter = $28,
          reporting_to = $29,
          mailing_address = $30, mailing_flat_no = $31, mailing_street = $32,
          mailing_city = $33, mailing_state = $34, mailing_country = $35,
          mailing_zip = $36, mailing_lat = $37, mailing_lng = $38,
          other_address = $39, other_flat_no = $40, other_street = $41,
          other_city = $42, other_state = $43, other_country = $44,
          other_zip = $45, other_lat = $46, other_lng = $47,
          is_primary = $48, notes = $49, description = $50, is_active = $51,
          updated_by = $52, updated_at = NOW()
         WHERE id = $1`,
        id,
        resolvedCustomerId,
        resolvedAccountId,
        nextName || existing.name,
        b.title !== undefined ? optStr(b.title) : (b.role !== undefined ? optStr(b.role) : existing.role),
        b.contactImage !== undefined
          ? promoteCrmUploadToRecordFolder(optStr(b.contactImage), 'contacts', existing.contact_no || id, 'image')
          : existing.contact_image,
        b.ownerId !== undefined ? optStr(b.ownerId) : existing.owner_id,
        b.leadSource !== undefined ? (b.leadSource && b.leadSource !== '-None-' ? optStr(b.leadSource) : null) : existing.lead_source,
        nextSal, nextFirst, nextLast,
        b.vendorId !== undefined ? optStr(b.vendorId) : existing.vendor_id,
        b.vendorName !== undefined ? optStr(b.vendorName) : existing.vendor_name,
        b.title !== undefined ? optStr(b.title) : existing.title,
        b.department !== undefined ? optStr(b.department) : existing.department,
        b.email !== undefined ? cleanEmail(b.email) : existing.email,
        b.phone !== undefined ? optStr(b.phone) : existing.phone,
        b.otherPhone !== undefined ? optStr(b.otherPhone) : existing.other_phone,
        b.homePhone !== undefined ? optStr(b.homePhone) : existing.home_phone,
        b.mobile !== undefined ? optStr(b.mobile) : existing.mobile,
        b.fax !== undefined ? optStr(b.fax) : existing.fax,
        b.dob !== undefined ? toIsoDate(b.dob) : toIsoDate(existing.dob),
        b.assistant !== undefined ? optStr(b.assistant) : existing.assistant,
        b.asstPhone !== undefined ? optStr(b.asstPhone) : existing.asst_phone,
        b.emailOptOut !== undefined ? Boolean(b.emailOptOut) : Boolean(existing.email_opt_out),
        b.skypeId !== undefined ? optStr(b.skypeId) : existing.skype_id,
        b.secondaryEmail !== undefined ? cleanEmail(b.secondaryEmail) : existing.secondary_email,
        b.twitter !== undefined ? (optStr(b.twitter) ? String(b.twitter).trim().replace(/^@+/, '') : null) : existing.twitter,
        b.reportingTo !== undefined ? optStr(b.reportingTo) : existing.reporting_to,
        b.mailingAddress !== undefined ? optStr(b.mailingAddress) : existing.mailing_address,
        b.mailingFlatNo !== undefined ? optStr(b.mailingFlatNo) : existing.mailing_flat_no,
        b.mailingStreet !== undefined ? optStr(b.mailingStreet) : existing.mailing_street,
        b.mailingCity !== undefined ? optStr(b.mailingCity) : existing.mailing_city,
        b.mailingState !== undefined ? optStr(b.mailingState) : existing.mailing_state,
        b.mailingCountry !== undefined ? (optStr(b.mailingCountry) || 'India') : existing.mailing_country,
        b.mailingZip !== undefined ? optStr(b.mailingZip) : existing.mailing_zip,
        b.mailingLat !== undefined ? optDec(b.mailingLat) : (existing.mailing_lat !== null ? num(existing.mailing_lat) : null),
        b.mailingLng !== undefined ? optDec(b.mailingLng) : (existing.mailing_lng !== null ? num(existing.mailing_lng) : null),
        b.otherAddress !== undefined ? optStr(b.otherAddress) : existing.other_address,
        b.otherFlatNo !== undefined ? optStr(b.otherFlatNo) : existing.other_flat_no,
        b.otherStreet !== undefined ? optStr(b.otherStreet) : existing.other_street,
        b.otherCity !== undefined ? optStr(b.otherCity) : existing.other_city,
        b.otherState !== undefined ? optStr(b.otherState) : existing.other_state,
        b.otherCountry !== undefined ? optStr(b.otherCountry) : existing.other_country,
        b.otherZip !== undefined ? optStr(b.otherZip) : existing.other_zip,
        b.otherLat !== undefined ? optDec(b.otherLat) : (existing.other_lat !== null ? num(existing.other_lat) : null),
        b.otherLng !== undefined ? optDec(b.otherLng) : (existing.other_lng !== null ? num(existing.other_lng) : null),
        b.isPrimary !== undefined ? Boolean(b.isPrimary) : Boolean(existing.is_primary),
        nextDesc,
        nextDesc,
        b.isActive !== undefined ? Boolean(b.isActive) : existing.is_active,
        getUserId(req)
      );

      const [updated] = await prisma.$queryRawUnsafe(
        `SELECT ct.*, ct.mailing_lat::float AS mailing_lat, ct.mailing_lng::float AS mailing_lng,
                ct.other_lat::float AS other_lat, ct.other_lng::float AS other_lng,
                COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), '') AS account_name,
                a.account_no AS account_no,
                COALESCE(s.name, ct.vendor_name) AS resolved_vendor_name,
                u.name AS owner_name, rt.name AS reporting_to_name
         FROM crm_contacts ct
         LEFT JOIN crm_accounts a ON a.id = ct.account_id
         LEFT JOIN "Customer" c ON c.id = ct.customer_id
         LEFT JOIN "Supplier" s ON s.id = ct.vendor_id
         LEFT JOIN "User" u ON u.id = ct.owner_id
         LEFT JOIN crm_contacts rt ON rt.id = ct.reporting_to
         WHERE ct.id = $1`,
        id
      );
      const diffCount = await logFieldChanges(req, 'Contact', id, existing, updated, {
        name: 'Contact Name',
        title: 'Title',
        department: 'Department',
        phone: 'Phone',
        mobile: 'Mobile',
        other_phone: 'Other Phone',
        home_phone: 'Home Phone',
        email: 'Email',
        secondary_email: 'Secondary Email',
        lead_source: 'Lead Source',
        vendor_name: 'Vendor Name',
        mailing_address: 'Mailing Address',
        mailing_city: 'Mailing City',
        mailing_state: 'Mailing State',
        other_address: 'Other Address',
        other_city: 'Other City',
        other_state: 'Other State',
        owner_id: 'Contact Owner',
        description: 'Description',
      });
      if (diffCount === 0) {
        await logCrmAudit(req, 'Contact', id, 'UPDATE', `Updated contact ${existing.contact_no || id} (${nextName})`);
      }

      // Cross-record FK sync: propagate Contact edits to linked Lead, Deals, Primary Customer & Meeting participants
      if (updated) {
        await prisma.$executeRawUnsafe(
          `UPDATE crm_leads SET
             contact_person = $2, first_name = COALESCE($3, first_name), last_name = COALESCE($4, last_name),
             salutation = COALESCE($5, salutation), title = COALESCE($6, title),
             phone = $7, mobile = $8, email = $9, secondary_email = $10,
             lead_image = COALESCE($11, lead_image),
             address_line = COALESCE($12, address_line),
             city = COALESCE($13, city),
             state = COALESCE($14, state),
             zip_code = COALESCE($15, zip_code),
             updated_at = NOW()
           WHERE converted_contact_id = $1 OR ($16::text IS NOT NULL AND id = $16)`,
          id,
          updated.name,
          updated.first_name,
          updated.last_name,
          updated.salutation,
          updated.title,
          updated.phone,
          updated.mobile,
          updated.email,
          updated.secondary_email,
          updated.contact_image,
          updated.mailing_address,
          updated.mailing_city,
          updated.mailing_state,
          updated.mailing_zip,
          updated.lead_id || null
        ).catch(() => {});

        await prisma.$executeRawUnsafe(
          `UPDATE crm_opportunities SET contact_name = $2, updated_at = NOW() WHERE contact_id = $1`,
          id,
          updated.name
        ).catch(() => {});

        if (updated.is_primary && (updated.account_id || updated.customer_id)) {
          await prisma.$executeRawUnsafe(
            `UPDATE crm_contacts SET is_primary = false, updated_at = NOW()
             WHERE id <> $1 AND is_active = true AND is_primary = true
               AND (($2::text IS NOT NULL AND account_id = $2) OR ($3::text IS NOT NULL AND customer_id = $3))`,
            id, updated.account_id || null, updated.customer_id || null
          ).catch(() => {});
        }

        if (updated.is_primary && updated.customer_id) {
          await prisma.customer.update({
            where: { id: updated.customer_id },
            data: {
              contactPerson: updated.name || undefined,
              phone: updated.phone || updated.mobile || null,
              email: updated.email || null,
            },
          }).catch(() => {});
        }

        const syncIds = [id, updated.lead_id].filter(Boolean);
        await prisma.$executeRawUnsafe(
          `UPDATE crm_meetings m SET
             participants = COALESCE((
               SELECT jsonb_agg(
                 CASE WHEN (p->>'id') = ANY($1::text[])
                   THEN p || jsonb_build_object('email', COALESCE($2, p->>'email'), 'name', COALESCE($3, p->>'name'))
                   ELSE p
                 END
               )
               FROM jsonb_array_elements(COALESCE(m.participants, '[]'::jsonb)) AS p
             ), '[]'::jsonb),
             updated_at = NOW()
           WHERE EXISTS (
             SELECT 1 FROM jsonb_array_elements(COALESCE(m.participants, '[]'::jsonb)) AS p
             WHERE (p->>'id') = ANY($1::text[])
           )`,
          syncIds,
          updated.email || null,
          updated.name || null
        ).catch(() => {});
      }
      res.json(updated);
    } catch (err) { next(err); }
  }

  async deactivateStandaloneContact(req, res, next) {
    try {
      await ensureReady();
      await prisma.$executeRawUnsafe(
        `UPDATE crm_contacts SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`,
        req.params.id, getUserId(req)
      );
      await logCrmAudit(req, 'Contact', req.params.id, 'DELETE', 'Soft-deleted contact');
      res.json({ ok: true });
    } catch (err) { next(err); }
  }

  // ─────────────────────── 2C. STANDALONE CRM ACCOUNTS ───────────────────────
  async listAccounts(req, res, next) {
    try {
      await ensureReady();
      const {
        search, accountName, accountNumber, ownerId, accountSite, accountType,
        industry, ownership, rating, phone, website, tickerSymbol, sicCode,
        billingCity, billingState, billingCountry, systemFilter, withPin, sort, includeInactive,
      } = req.query;

      const where = [];
      const params = [];
      if (includeInactive !== 'true') where.push('a.is_active = true');
      if (ownerId) { params.push(ownerId); where.push(`a.owner_id = $${params.length}`); }
      if (accountName && String(accountName).trim()) { params.push(`%${String(accountName).trim()}%`); where.push(`a.account_name ILIKE $${params.length}`); }
      if (accountNumber && String(accountNumber).trim()) { params.push(`%${String(accountNumber).trim()}%`); where.push(`(COALESCE(a.account_number,'') ILIKE $${params.length} OR a.account_no ILIKE $${params.length})`); }
      if (accountSite && String(accountSite).trim()) { params.push(`%${String(accountSite).trim()}%`); where.push(`COALESCE(a.account_site,'') ILIKE $${params.length}`); }
      if (accountType) { params.push(accountType); where.push(`LOWER(COALESCE(a.account_type,'')) = LOWER($${params.length})`); }
      if (industry) { params.push(industry); where.push(`LOWER(COALESCE(a.industry,'')) = LOWER($${params.length})`); }
      if (ownership) { params.push(ownership); where.push(`LOWER(COALESCE(a.ownership,'')) = LOWER($${params.length})`); }
      if (rating) { params.push(rating); where.push(`LOWER(COALESCE(a.rating,'')) = LOWER($${params.length})`); }
      if (phone && String(phone).trim()) { params.push(`%${String(phone).trim()}%`); where.push(`COALESCE(a.phone,'') ILIKE $${params.length}`); }
      if (website && String(website).trim()) { params.push(`%${String(website).trim()}%`); where.push(`COALESCE(a.website,'') ILIKE $${params.length}`); }
      if (tickerSymbol && String(tickerSymbol).trim()) { params.push(`%${String(tickerSymbol).trim()}%`); where.push(`COALESCE(a.ticker_symbol,'') ILIKE $${params.length}`); }
      if (sicCode && String(sicCode).trim()) { params.push(`%${String(sicCode).trim()}%`); where.push(`COALESCE(a.sic_code,'') ILIKE $${params.length}`); }
      if (billingCity && String(billingCity).trim()) { params.push(`%${String(billingCity).trim()}%`); where.push(`COALESCE(a.billing_city,'') ILIKE $${params.length}`); }
      if (billingState && String(billingState).trim()) { params.push(`%${String(billingState).trim()}%`); where.push(`COALESCE(a.billing_state,'') ILIKE $${params.length}`); }
      if (billingCountry && String(billingCountry).trim()) { params.push(`%${String(billingCountry).trim()}%`); where.push(`COALESCE(a.billing_country,'') ILIKE $${params.length}`); }
      if (withPin === 'true') where.push(`((a.billing_lat IS NOT NULL AND a.billing_lng IS NOT NULL) OR (a.shipping_lat IS NOT NULL AND a.shipping_lng IS NOT NULL))`);
      if (systemFilter === 'with_pin') where.push(`((a.billing_lat IS NOT NULL AND a.billing_lng IS NOT NULL) OR (a.shipping_lat IS NOT NULL AND a.shipping_lng IS NOT NULL))`);
      if (systemFilter === 'has_parent') where.push(`a.parent_account_id IS NOT NULL`);
      if (systemFilter === 'has_website') where.push(`NULLIF(TRIM(COALESCE(a.website,'')),'') IS NOT NULL`);
      if (systemFilter === 'has_phone') where.push(`NULLIF(TRIM(COALESCE(a.phone,'')),'') IS NOT NULL`);
      if (systemFilter === 'linked_erp') where.push(`a.customer_id IS NOT NULL`);
      if (systemFilter === 'open_opps') where.push(`EXISTS (SELECT 1 FROM crm_opportunities o WHERE o.is_active = true AND (o.account_id = a.id OR (a.customer_id IS NOT NULL AND o.customer_id = a.customer_id)) AND LOWER(o.stage) NOT IN ('won','lost','closed won','closed lost','closed lost to competition'))`);
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(a.account_no ILIKE $${idx} OR a.account_name ILIKE $${idx} OR COALESCE(a.account_number,'') ILIKE $${idx} OR COALESCE(a.account_site,'') ILIKE $${idx} OR COALESCE(a.phone,'') ILIKE $${idx} OR COALESCE(a.website,'') ILIKE $${idx} OR COALESCE(a.industry,'') ILIKE $${idx} OR COALESCE(a.billing_city,'') ILIKE $${idx} OR COALESCE(a.billing_address,'') ILIKE $${idx})`);
      }

      const sortMap = {
        newest: 'a.created_at DESC',
        oldest: 'a.created_at ASC',
        name_asc: 'LOWER(a.account_name) ASC',
        name_desc: 'LOWER(a.account_name) DESC',
        owner_asc: 'LOWER(COALESCE(u.name,\'\')) ASC, LOWER(a.account_name) ASC',
        revenue_desc: 'COALESCE(a.annual_revenue, 0) DESC',
      };
      const orderBy = sortMap[sort] || 'a.created_at DESC';

      const rows = await queryCrmRowsWithRetry(`
        SELECT a.*,
               a.annual_revenue::float AS annual_revenue,
               a.billing_lat::float AS billing_lat,
               a.billing_lng::float AS billing_lng,
               a.shipping_lat::float AS shipping_lat,
               a.shipping_lng::float AS shipping_lng,
               u.name AS owner_name,
               pa.account_name AS parent_account_name,
               c.name AS erp_customer_name,
               c.gstin AS erp_gstin
        FROM crm_accounts a
        LEFT JOIN "User" u ON u.id = a.owner_id
        LEFT JOIN crm_accounts pa ON pa.id = a.parent_account_id
        LEFT JOIN "Customer" c ON c.id = a.customer_id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY ${orderBy}
      `, ...params);

      res.json(rows);
    } catch (err) { next(err); }
  }

  async getAccountById(req, res, next) {
    try {
      await ensureReady();
      const [row] = await prisma.$queryRawUnsafe(`
        SELECT a.*,
               a.annual_revenue::float AS annual_revenue,
               a.billing_lat::float AS billing_lat,
               a.billing_lng::float AS billing_lng,
               a.shipping_lat::float AS shipping_lat,
               a.shipping_lng::float AS shipping_lng,
               u.name AS owner_name,
               pa.account_name AS parent_account_name,
               c.name AS erp_customer_name,
               c.gstin AS erp_gstin
        FROM crm_accounts a
        LEFT JOIN "User" u ON u.id = a.owner_id
        LEFT JOIN crm_accounts pa ON pa.id = a.parent_account_id
        LEFT JOIN "Customer" c ON c.id = a.customer_id
        WHERE a.id = $1
      `, req.params.id);
      if (!row) return res.status(404).json({ message: 'Account not found.' });
      res.json(row);
    } catch (err) { next(err); }
  }

  async createAccount(req, res, next) {
    try {
      await ensureReady();
      const b = req.body;
      if (!optStr(b.accountName)) {
        return res.status(400).json({ message: 'Account Name is required.' });
      }
      const id = newId();
      const accountNo = await nextCrmNumber('ACC');
      const finalOwner = optStr(b.ownerId) || getUserId(req);
      const cleanNone = (v) => (v && v !== '-None-' ? optStr(v) : null);

      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_accounts (
          id, account_no, customer_id, account_image, owner_id, account_name, account_site,
          parent_account_id, account_number, account_type, industry, annual_revenue,
          rating, phone, fax, website, ticker_symbol, ownership, employees, sic_code,
          billing_address, billing_flat_no, billing_street, billing_city, billing_state,
          billing_country, billing_zip, billing_lat, billing_lng,
          shipping_address, shipping_flat_no, shipping_street, shipping_city, shipping_state,
          shipping_country, shipping_zip, shipping_lat, shipping_lng,
          description, created_by, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,
          $8,$9,$10,$11,$12,
          $13,$14,$15,$16,$17,$18,$19,$20,
          $21,$22,$23,$24,$25,
          $26,$27,$28,$29,
          $30,$31,$32,$33,$34,
          $35,$36,$37,$38,
          $39,$40,$40
        )`,
        id, accountNo, optStr(b.customerId),
        promoteCrmUploadToRecordFolder(optStr(b.accountImage), 'accounts', accountNo, 'logo'), finalOwner,
        optStr(b.accountName), optStr(b.accountSite), optStr(b.parentAccountId),
        optStr(b.accountNumber) || accountNo, cleanNone(b.accountType), cleanNone(b.industry),
        optDec(b.annualRevenue), cleanNone(b.rating), optStr(b.phone), optStr(b.fax),
        optStr(b.website), optStr(b.tickerSymbol), cleanNone(b.ownership),
        optInt(b.employees), optStr(b.sicCode),
        optStr(b.billingAddress), optStr(b.billingFlatNo), optStr(b.billingStreet),
        optStr(b.billingCity), optStr(b.billingState), optStr(b.billingCountry) || 'India',
        optStr(b.billingZip), optDec(b.billingLat), optDec(b.billingLng),
        optStr(b.shippingAddress), optStr(b.shippingFlatNo), optStr(b.shippingStreet),
        optStr(b.shippingCity), optStr(b.shippingState), optStr(b.shippingCountry),
        optStr(b.shippingZip), optDec(b.shippingLat), optDec(b.shippingLng),
        optStr(b.description), getUserId(req)
      );

      await logCrmAudit(req, 'Account', id, 'CREATE', `Created account ${accountNo} (${optStr(b.accountName)})`);
      const createdCustomerId = optStr(b.customerId);
      if (createdCustomerId) {
        await Promise.all([
          prisma.$executeRawUnsafe(
            `UPDATE crm_contacts SET account_id = $1, updated_at = NOW() WHERE customer_id = $2 AND account_id IS NULL`,
            id, createdCustomerId
          ).catch(() => {}),
          prisma.$executeRawUnsafe(
            `UPDATE crm_opportunities SET account_id = $1, account_name = COALESCE(NULLIF($3,''), account_name), updated_at = NOW() WHERE customer_id = $2 AND account_id IS NULL`,
            id, createdCustomerId, optStr(b.accountName)
          ).catch(() => {}),
        ]);
      }
      const [created] = await prisma.$queryRawUnsafe(`
        SELECT a.*, a.annual_revenue::float AS annual_revenue,
               a.billing_lat::float AS billing_lat, a.billing_lng::float AS billing_lng,
               a.shipping_lat::float AS shipping_lat, a.shipping_lng::float AS shipping_lng,
               u.name AS owner_name, pa.account_name AS parent_account_name, c.name AS erp_customer_name
        FROM crm_accounts a
        LEFT JOIN "User" u ON u.id = a.owner_id
        LEFT JOIN crm_accounts pa ON pa.id = a.parent_account_id
        LEFT JOIN "Customer" c ON c.id = a.customer_id
        WHERE a.id = $1
      `, id);
      res.status(201).json(created);
    } catch (err) {
      if (err?.code === '23505' || err?.meta?.code === '23505') {
        return res.status(409).json({ message: 'That ERP Customer is already linked to another CRM Account.' });
      }
      next(err);
    }
  }

  async updateAccount(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_accounts WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Account not found.' });

      const b = req.body;
      const cleanNone = (v, fallback) => (v !== undefined ? (v && v !== '-None-' ? optStr(v) : null) : fallback);

      await prisma.$executeRawUnsafe(
        `UPDATE crm_accounts SET
          customer_id = $2, account_image = $3, owner_id = $4, account_name = $5,
          account_site = $6, parent_account_id = $7, account_number = $8, account_type = $9,
          industry = $10, annual_revenue = $11, rating = $12, phone = $13, fax = $14,
          website = $15, ticker_symbol = $16, ownership = $17, employees = $18, sic_code = $19,
          billing_address = $20, billing_flat_no = $21, billing_street = $22,
          billing_city = $23, billing_state = $24, billing_country = $25,
          billing_zip = $26, billing_lat = $27, billing_lng = $28,
          shipping_address = $29, shipping_flat_no = $30, shipping_street = $31,
          shipping_city = $32, shipping_state = $33, shipping_country = $34,
          shipping_zip = $35, shipping_lat = $36, shipping_lng = $37,
          description = $38, is_active = $39, updated_by = $40, updated_at = NOW()
         WHERE id = $1`,
        id,
        b.customerId !== undefined ? optStr(b.customerId) : existing.customer_id,
        b.accountImage !== undefined
          ? promoteCrmUploadToRecordFolder(optStr(b.accountImage), 'accounts', existing.account_no, 'logo')
          : existing.account_image,
        b.ownerId !== undefined ? optStr(b.ownerId) : existing.owner_id,
        b.accountName !== undefined ? (optStr(b.accountName) || existing.account_name) : existing.account_name,
        b.accountSite !== undefined ? optStr(b.accountSite) : existing.account_site,
        b.parentAccountId !== undefined ? (optStr(b.parentAccountId) === id ? null : optStr(b.parentAccountId)) : existing.parent_account_id,
        b.accountNumber !== undefined ? optStr(b.accountNumber) : existing.account_number,
        cleanNone(b.accountType, existing.account_type),
        cleanNone(b.industry, existing.industry),
        b.annualRevenue !== undefined ? optDec(b.annualRevenue) : (existing.annual_revenue !== null ? num(existing.annual_revenue) : null),
        cleanNone(b.rating, existing.rating),
        b.phone !== undefined ? optStr(b.phone) : existing.phone,
        b.fax !== undefined ? optStr(b.fax) : existing.fax,
        b.website !== undefined ? optStr(b.website) : existing.website,
        b.tickerSymbol !== undefined ? optStr(b.tickerSymbol) : existing.ticker_symbol,
        cleanNone(b.ownership, existing.ownership),
        b.employees !== undefined ? optInt(b.employees) : existing.employees,
        b.sicCode !== undefined ? optStr(b.sicCode) : existing.sic_code,
        b.billingAddress !== undefined ? optStr(b.billingAddress) : existing.billing_address,
        b.billingFlatNo !== undefined ? optStr(b.billingFlatNo) : existing.billing_flat_no,
        b.billingStreet !== undefined ? optStr(b.billingStreet) : existing.billing_street,
        b.billingCity !== undefined ? optStr(b.billingCity) : existing.billing_city,
        b.billingState !== undefined ? optStr(b.billingState) : existing.billing_state,
        b.billingCountry !== undefined ? (optStr(b.billingCountry) || 'India') : existing.billing_country,
        b.billingZip !== undefined ? optStr(b.billingZip) : existing.billing_zip,
        b.billingLat !== undefined ? optDec(b.billingLat) : (existing.billing_lat !== null ? num(existing.billing_lat) : null),
        b.billingLng !== undefined ? optDec(b.billingLng) : (existing.billing_lng !== null ? num(existing.billing_lng) : null),
        b.shippingAddress !== undefined ? optStr(b.shippingAddress) : existing.shipping_address,
        b.shippingFlatNo !== undefined ? optStr(b.shippingFlatNo) : existing.shipping_flat_no,
        b.shippingStreet !== undefined ? optStr(b.shippingStreet) : existing.shipping_street,
        b.shippingCity !== undefined ? optStr(b.shippingCity) : existing.shipping_city,
        b.shippingState !== undefined ? optStr(b.shippingState) : existing.shipping_state,
        b.shippingCountry !== undefined ? optStr(b.shippingCountry) : existing.shipping_country,
        b.shippingZip !== undefined ? optStr(b.shippingZip) : existing.shipping_zip,
        b.shippingLat !== undefined ? optDec(b.shippingLat) : (existing.shipping_lat !== null ? num(existing.shipping_lat) : null),
        b.shippingLng !== undefined ? optDec(b.shippingLng) : (existing.shipping_lng !== null ? num(existing.shipping_lng) : null),
        b.description !== undefined ? optStr(b.description) : existing.description,
        b.isActive !== undefined ? Boolean(b.isActive) : existing.is_active,
        getUserId(req)
      );

      const [updated] = await prisma.$queryRawUnsafe(`
        SELECT a.*, a.annual_revenue::float AS annual_revenue,
               a.billing_lat::float AS billing_lat, a.billing_lng::float AS billing_lng,
               a.shipping_lat::float AS shipping_lat, a.shipping_lng::float AS shipping_lng,
               u.name AS owner_name, pa.account_name AS parent_account_name, c.name AS erp_customer_name
        FROM crm_accounts a
        LEFT JOIN "User" u ON u.id = a.owner_id
        LEFT JOIN crm_accounts pa ON pa.id = a.parent_account_id
        LEFT JOIN "Customer" c ON c.id = a.customer_id
        WHERE a.id = $1
      `, id);
      const diffCount = await logFieldChanges(req, 'Account', id, existing, updated, {
        account_name: 'Account Name',
        account_site: 'Account Site',
        account_number: 'Account Number',
        account_type: 'Account Type',
        industry: 'Industry',
        annual_revenue: 'Annual Revenue',
        rating: 'Rating',
        phone: 'Phone',
        fax: 'Fax',
        website: 'Website',
        ownership: 'Ownership',
        employees: 'Employees',
        billing_address: 'Billing Address',
        billing_city: 'Billing City',
        billing_state: 'Billing State',
        shipping_address: 'Shipping Address',
        shipping_city: 'Shipping City',
        shipping_state: 'Shipping State',
        owner_id: 'Account Owner',
        description: 'Description',
      });
      if (diffCount === 0) {
        await logCrmAudit(req, 'Account', id, 'UPDATE', `Updated account ${existing.account_no}`);
      }

      // Cross-record FK sync: propagate Account edits to linked Customer, Deals & Converted Leads
      if (updated) {
        if (updated.customer_id) {
          await prisma.customer.update({
            where: { id: updated.customer_id },
            data: {
              name: updated.account_name || undefined,
              phone: updated.phone || null,
              address: updated.billing_address || undefined,
            },
          }).catch(() => {});
          await prisma.$executeRawUnsafe(
            `UPDATE crm_leads SET
               company_name = COALESCE(NULLIF($2,''), company_name),
               phone = COALESCE($3, phone),
               website = COALESCE($4, website),
               updated_at = NOW()
             WHERE converted_customer_id = $1`,
            updated.customer_id,
            updated.account_name,
            updated.phone,
            updated.website
          ).catch(() => {});
          await prisma.$executeRawUnsafe(
            `UPDATE crm_contacts SET account_id = $1, updated_at = NOW() WHERE customer_id = $2 AND account_id IS NULL`,
            id, updated.customer_id
          ).catch(() => {});
        }
        await prisma.$executeRawUnsafe(
          `UPDATE crm_opportunities SET
             account_id = COALESCE(account_id, $1),
             account_name = $2,
             updated_at = NOW()
           WHERE account_id = $1 OR ($3::text IS NOT NULL AND customer_id = $3)`,
          id,
          updated.account_name,
          updated.customer_id || null
        ).catch(() => {});
      }
      res.json(updated);
    } catch (err) {
      if (err?.code === '23505' || err?.meta?.code === '23505') {
        return res.status(409).json({ message: 'That ERP Customer is already linked to another CRM Account.' });
      }
      next(err);
    }
  }

  async deactivateAccount(req, res, next) {
    try {
      await ensureReady();
      await prisma.$executeRawUnsafe(
        `UPDATE crm_accounts SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`,
        req.params.id, getUserId(req)
      );
      await logCrmAudit(req, 'Account', req.params.id, 'DELETE', 'Soft-deleted account');
      res.json({ ok: true });
    } catch (err) { next(err); }
  }

  async syncErpCustomersToAccounts(req, res, next) {
    try {
      await ensureReady();
      const map = await fetchLiveCustomerMap();
      let synced = 0;
      let skipped = 0;
      for (const c of map.values()) {
        const exists = await prisma.$queryRawUnsafe(
          `SELECT id FROM crm_accounts WHERE customer_id = $1 LIMIT 1`,
          c.id
        );
        if (exists[0]) {
          skipped += 1;
          continue;
        }
        const id = newId();
        const accountNo = await nextCrmNumber('ACC');
        await prisma.$executeRawUnsafe(
          `INSERT INTO crm_accounts (
            id, account_no, customer_id, owner_id, account_name, account_number,
            account_type, industry, rating, phone,
            billing_address, billing_state, billing_country,
            shipping_address, description, created_by, updated_by
          ) VALUES (
            $1,$2,$3,$4,$5,$6,
            'Customer',$7,$8,$9,
            $10,$11,'India',
            $12,$13,$14,$14
          ) ON CONFLICT (customer_id) WHERE customer_id IS NOT NULL DO NOTHING`,
          id, accountNo, c.id, c.owner_id || getUserId(req), c.name, c.customer_code || accountNo,
          c.industry || null,
          String(c.effective_status || 'Active').toLowerCase() === 'active' ? 'Active' : null,
          c.phone || null,
          c.address || null,
          c.state || null,
          c.delivery_address || c.address || null,
          c.gstin ? `Linked ERP Customer · GSTIN: ${c.gstin}` : 'Linked ERP Customer',
          getUserId(req)
        );
        synced += 1;
      }
      await logCrmAudit(req, 'Account', null, 'SYNC_ERP', `Synced ${synced} ERP customer(s) to CRM Accounts (${skipped} already linked)`);
      res.json({ synced, skipped, totalErpCustomers: map.size });
    } catch (err) { next(err); }
  }

  async importLeads(req, res, next) {
    try {
      await ensureReady();
      const { rows } = req.body;
      if (!Array.isArray(rows) || rows.length === 0) {
        return res.status(400).json({ message: 'No rows provided for import.' });
      }
      let imported = 0;
      const skipped = [];
      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i] || {};
        const companyName = String(r.companyName || r.company || r.Company || '').trim();
        const contactPerson = String(r.contactPerson || r.contact || r.Contact || '').trim();
        const phone = String(r.phone || r.Phone || '').trim();
        const email = String(r.email || r.Email || '').trim().toLowerCase();
        if (!companyName || !contactPerson || (!phone && !email)) {
          skipped.push({ row: i + 1, reason: 'Missing company, contact, or phone/email' });
          continue;
        }
        const leadNo = await nextCrmNumber('LD');
        await prisma.$executeRawUnsafe(
          `INSERT INTO crm_leads (id, lead_no, company_name, contact_person, phone, email, city, state, industry, source, product_interest, owner_id, status, notes, created_by, updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'New',$13,$14,$14)`,
          newId(), leadNo, companyName, contactPerson, phone || null, email || null,
          String(r.city || r.City || '').trim() || null,
          String(r.state || r.State || '').trim() || null,
          String(r.industry || r.Industry || 'Other').trim(),
          String(r.source || r.Source || 'Website').trim(),
          String(r.productInterest || r.Product || '').trim() || null,
          getUserId(req),
          String(r.notes || '').trim() || null,
          getUserId(req)
        );
        imported += 1;
      }
      await logCrmAudit(req, 'Lead', null, 'IMPORT', `Imported ${imported} leads (${skipped.length} skipped)`);
      res.json({ imported, skipped });
    } catch (err) {
      next(err);
    }
  }

  // ─────────────────────── 3. CUSTOMERS (LIST & 360° VIEW) ───────────────────────
  async listCustomers(req, res, next) {
    try {
      await ensureReady();
      const { search, status, region } = req.query;
      const map = await fetchLiveCustomerMap();
      const [contactsCount, oppsCount, orderStats] = await Promise.all([
        prisma.$queryRawUnsafe(`SELECT customer_id, count(*)::int AS cnt FROM crm_contacts WHERE is_active = true GROUP BY customer_id`),
        prisma.$queryRawUnsafe(`SELECT customer_id, count(*)::int AS cnt, COALESCE(SUM(value) FILTER (WHERE stage NOT IN ('Won','Lost')), 0)::float AS open_val FROM crm_opportunities WHERE is_active = true GROUP BY customer_id`),
        prisma.$queryRawUnsafe(`
          SELECT customer_id,
                 COUNT(*) FILTER (WHERE type = 'Sales Order')::int AS so_count,
                 COUNT(*) FILTER (WHERE type IN ('Invoice','Tax Invoice','POS'))::int AS inv_count,
                 COALESCE(SUM(grand_total) FILTER (WHERE type IN ('Sales Order','Invoice','Tax Invoice','POS')), 0)::float AS total_business
          FROM customer_orders
          WHERE deleted_at IS NULL
          GROUP BY customer_id
        `),
      ]);
      const cMap = new Map(contactsCount.map((r) => [r.customer_id, r.cnt]));
      const oMap = new Map(oppsCount.map((r) => [r.customer_id, r]));
      const sMap = new Map(orderStats.map((r) => [r.customer_id, r]));

      let list = [...map.values()].map((c) => ({
        ...c,
        contacts_count: cMap.get(c.id) || 0,
        open_opps_count: num(oMap.get(c.id)?.cnt),
        open_pipeline_value: round2(num(oMap.get(c.id)?.open_val)),
        erp_so_count: num(sMap.get(c.id)?.so_count),
        erp_invoice_count: num(sMap.get(c.id)?.inv_count),
        erp_total_business: round2(num(sMap.get(c.id)?.total_business)),
      }));

      if (search && String(search).trim()) {
        const q = String(search).trim().toLowerCase();
        list = list.filter((c) =>
          [c.name, c.customer_code, c.gstin, c.phone, c.email, c.state, c.pan]
            .some((f) => String(f || '').toLowerCase().includes(q))
        );
      }
      if (status) list = list.filter((c) => String(c.effective_status).toLowerCase() === String(status).toLowerCase());
      if (region) list = list.filter((c) => String(c.state).toLowerCase() === String(region).toLowerCase());

      res.json(list);
    } catch (err) {
      next(err);
    }
  }

  async getCustomer360(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const map = await fetchLiveCustomerMap();
      const customer = map.get(id);
      if (!customer) return res.status(404).json({ message: 'Customer not found.' });

      const [
        contacts,
        addresses,
        opportunities,
        crmQuotes,
        crmOrders,
        erpOrders,
        complaints,
        activities,
        notes,
        attachments,
        arAging,
        suppliers,
      ] = await Promise.all([
        prisma.$queryRawUnsafe(`SELECT * FROM crm_contacts WHERE customer_id = $1 AND is_active = true ORDER BY is_primary DESC, name ASC`, id),
        prisma.$queryRawUnsafe(`SELECT * FROM crm_addresses WHERE customer_id = $1 AND is_active = true ORDER BY is_default DESC, plant_name ASC`, id),
        prisma.$queryRawUnsafe(`SELECT o.*, u.name AS owner_name FROM crm_opportunities o LEFT JOIN "User" u ON u.id = o.owner_id WHERE o.customer_id = $1 AND o.is_active = true ORDER BY o.created_at DESC`, id),
        prisma.$queryRawUnsafe(`SELECT * FROM crm_quotations WHERE customer_id = $1 AND is_active = true ORDER BY created_at DESC`, id),
        prisma.$queryRawUnsafe(`SELECT * FROM crm_sales_orders WHERE customer_id = $1 AND is_active = true ORDER BY created_at DESC`, id),
        prisma.$queryRawUnsafe(`
          SELECT id, reference_no, doc_no, type, status, delivery_date, grand_total::float AS grand_total,
                 amount_paid::float AS amount_paid, payment_status, created_at, vehicle_no, eway_bill_no
          FROM customer_orders
          WHERE customer_id = $1 AND deleted_at IS NULL
          ORDER BY created_at DESC
        `, id),
        prisma.$queryRawUnsafe(`SELECT * FROM crm_complaints WHERE customer_id = $1 AND is_active = true ORDER BY created_at DESC`, id),
        prisma.$queryRawUnsafe(`SELECT a.*, u.name AS assigned_name FROM crm_activities a LEFT JOIN "User" u ON u.id = a.assigned_to WHERE a.is_active = true AND a.related_type = 'Customer' AND a.related_id = $1 ORDER BY a.due_at DESC`, id),
        prisma.$queryRawUnsafe(`SELECT * FROM crm_notes WHERE entity_type = 'Customer' AND entity_id = $1 AND is_active = true ORDER BY created_at DESC`, id),
        prisma.$queryRawUnsafe(`SELECT * FROM crm_attachments WHERE entity_type = 'Customer' AND entity_id = $1 AND is_active = true ORDER BY created_at DESC`, id),
        prisma.$queryRawUnsafe(`SELECT * FROM v_aging_receivables WHERE UPPER(TRIM(party_name)) = UPPER(TRIM($1)) LIMIT 1`, customer.name).catch(() => []),
        prisma.$queryRawUnsafe(`SELECT id, name, phone, email, gstin FROM "Supplier" ORDER BY name ASC LIMIT 20`),
      ]);

      res.json({
        customer,
        arAging: arAging[0] || { total_outstanding: customer.outstanding, current_due: 0, bucket_0_30: 0, bucket_31_60: 0, bucket_61_90: 0, bucket_90_plus: 0 },
        contacts,
        addresses,
        opportunities,
        crmQuotes,
        crmOrders,
        erpOrders,
        erpQuotations: erpOrders.filter((o) => o.type === 'Quotation'),
        erpSalesOrders: erpOrders.filter((o) => o.type === 'Sales Order'),
        erpInvoices: erpOrders.filter((o) => ['Invoice', 'Tax Invoice', 'POS'].includes(o.type)),
        complaints,
        activities,
        notes,
        attachments,
        suppliers,
      });
    } catch (err) {
      next(err);
    }
  }

  async upsertCustomerProfile(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const { pan, paymentTerms, crmStatus, priceListId, region, industry, ownerId, notes } = req.body;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_customer_profiles WHERE customer_id = $1`, id);
      const code = existing?.customer_code || (await nextCrmNumber('CUS'));

      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_customer_profiles (customer_id, customer_code, pan, payment_terms, crm_status, price_list_id, region, industry, owner_id, notes, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11)
         ON CONFLICT (customer_id) DO UPDATE SET
           pan = COALESCE($3, crm_customer_profiles.pan),
           payment_terms = COALESCE($4, crm_customer_profiles.payment_terms),
           crm_status = COALESCE($5, crm_customer_profiles.crm_status),
           price_list_id = $6,
           region = COALESCE($7, crm_customer_profiles.region),
           industry = COALESCE($8, crm_customer_profiles.industry),
           owner_id = $9,
           notes = COALESCE($10, crm_customer_profiles.notes),
           updated_by = $11,
           updated_at = NOW()`,
        id, code, pan ? String(pan).toUpperCase().trim() : null,
        paymentTerms || '30 days', crmStatus || 'Active',
        priceListId || null, region || null, industry || null, ownerId || null,
        notes || null, getUserId(req)
      );
      await logCrmAudit(req, 'Customer', id, 'UPDATE_PROFILE', `Updated CRM profile ${code} (status: ${crmStatus || 'Active'})`);
      const [updated] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_customer_profiles WHERE customer_id = $1`, id);
      res.json(updated);
    } catch (err) {
      next(err);
    }
  }

  async addContact(req, res, next) {
    try {
      await ensureReady();
      const { id: customerId } = req.params;
      const { name, role, phone, email, isPrimary, notes } = req.body;
      if (!String(name || '').trim()) return res.status(400).json({ message: 'Contact name is required.' });
      const cid = newId();
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_contacts (id, customer_id, name, role, phone, email, is_primary, notes, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`,
        cid, customerId, String(name).trim(), role || null, phone || null, email || null,
        Boolean(isPrimary), notes || null, getUserId(req)
      );
      const [row] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_contacts WHERE id = $1`, cid);
      res.status(201).json(row);
    } catch (err) { next(err); }
  }

  async deactivateContact(req, res, next) {
    try {
      await ensureReady();
      await prisma.$executeRawUnsafe(`UPDATE crm_contacts SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`, req.params.contactId, getUserId(req));
      res.json({ ok: true });
    } catch (err) { next(err); }
  }

  async addAddress(req, res, next) {
    try {
      await ensureReady();
      const { id: customerId } = req.params;
      const { plantName, addressType, line1, line2, line3, city, state, gstin, isDefault } = req.body;
      if (!String(plantName || '').trim()) return res.status(400).json({ message: 'Plant / Address name is required.' });
      const aid = newId();
      const cleanGstin = gstin ? String(gstin).toUpperCase().trim() : null;
      const stateCode = cleanGstin && cleanGstin.length >= 2 ? cleanGstin.slice(0, 2) : null;
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_addresses (id, customer_id, plant_name, address_type, address_line_1, address_line_2, address_line_3, city, state, state_code, gstin, is_default, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$13)`,
        aid, customerId, String(plantName).trim(), addressType || 'Ship-to',
        line1 || null, line2 || null, line3 || null, city || null,
        state || (stateCode ? stateNameFromGstin(cleanGstin) : null),
        stateCode, cleanGstin, Boolean(isDefault), getUserId(req)
      );
      const [row] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_addresses WHERE id = $1`, aid);
      res.status(201).json(row);
    } catch (err) { next(err); }
  }

  async deactivateAddress(req, res, next) {
    try {
      await ensureReady();
      await prisma.$executeRawUnsafe(`UPDATE crm_addresses SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`, req.params.addressId, getUserId(req));
      res.json({ ok: true });
    } catch (err) { next(err); }
  }

  // ─────────────────────── 4. DEALS (OPPORTUNITIES) ───────────────────────
  async listOpportunities(req, res, next) {
    try {
      await ensureReady();
      const {
        search, stage, ownerId, systemFilter, includeInactive, sort,
        accountName, contactName, dealType, leadSource, campaignSource, nextStep,
        city, state, country, minAmount, maxAmount,
      } = req.query;
      const where = [];
      const params = [];
      if (includeInactive !== 'true') where.push('o.is_active = true');
      if (stage) { params.push(stage); where.push(`LOWER(o.stage) = LOWER($${params.length})`); }
      if (ownerId) { params.push(ownerId); where.push(`o.owner_id = $${params.length}`); }
      else if (!isSalesHeadOrAdmin(req.user?.role)) {
        params.push(getUserId(req));
        where.push(`o.owner_id = $${params.length}`);
      }
      if (accountName && String(accountName).trim()) {
        params.push(`%${String(accountName).trim()}%`);
        const idx = params.length;
        where.push(`COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') ILIKE $${idx}`);
      }
      if (contactName && String(contactName).trim()) {
        params.push(`%${String(contactName).trim()}%`);
        const idx = params.length;
        where.push(`COALESCE(NULLIF(ct.name,''), NULLIF(o.contact_name,''), '') ILIKE $${idx}`);
      }
      if (dealType) { params.push(dealType); where.push(`LOWER(COALESCE(o.deal_type,'')) = LOWER($${params.length})`); }
      if (leadSource) { params.push(leadSource); where.push(`LOWER(COALESCE(o.lead_source,'')) = LOWER($${params.length})`); }
      if (campaignSource && String(campaignSource).trim()) {
        params.push(`%${String(campaignSource).trim()}%`);
        where.push(`COALESCE(o.campaign_source,'') ILIKE $${params.length}`);
      }
      if (nextStep && String(nextStep).trim()) {
        params.push(`%${String(nextStep).trim()}%`);
        where.push(`COALESCE(o.next_step,'') ILIKE $${params.length}`);
      }
      if (city && String(city).trim()) {
        params.push(`%${String(city).trim()}%`);
        where.push(`COALESCE(o.city,'') ILIKE $${params.length}`);
      }
      if (state && String(state).trim()) {
        params.push(`%${String(state).trim()}%`);
        where.push(`COALESCE(o.state,'') ILIKE $${params.length}`);
      }
      if (country && String(country).trim()) {
        params.push(`%${String(country).trim()}%`);
        where.push(`COALESCE(o.country,'') ILIKE $${params.length}`);
      }
      if (minAmount !== undefined && String(minAmount).trim() !== '') {
        params.push(num(minAmount, 0));
        where.push(`o.value >= $${params.length}`);
      }
      if (maxAmount !== undefined && String(maxAmount).trim() !== '') {
        params.push(num(maxAmount, 0));
        where.push(`o.value <= $${params.length}`);
      }
      if (req.query.withPin === 'true') where.push(`o.latitude IS NOT NULL AND o.longitude IS NOT NULL`);
      if (systemFilter === 'with_pin') where.push(`o.latitude IS NOT NULL AND o.longitude IS NOT NULL`);
      if (systemFilter === 'open') where.push(`LOWER(o.stage) NOT IN ('won','lost','closed won','closed lost','closed lost to competition')`);
      if (systemFilter === 'closed_won') where.push(`LOWER(o.stage) IN ('won','closed won')`);
      if (systemFilter === 'closed_lost') where.push(`LOWER(o.stage) IN ('lost','closed lost','closed lost to competition')`);
      if (systemFilter === 'closing_soon') where.push(`o.expected_close IS NOT NULL AND o.expected_close BETWEEN CURRENT_DATE AND (CURRENT_DATE + INTERVAL '30 days') AND LOWER(o.stage) NOT IN ('won','lost','closed won','closed lost','closed lost to competition')`);
      if (systemFilter === 'overdue') where.push(`o.expected_close IS NOT NULL AND o.expected_close < CURRENT_DATE AND LOWER(o.stage) NOT IN ('won','lost','closed won','closed lost','closed lost to competition')`);
      if (systemFilter === 'activities') where.push(`(EXISTS (SELECT 1 FROM crm_tasks tk WHERE tk.related_id = o.id AND tk.is_active = true) OR EXISTS (SELECT 1 FROM crm_meetings mt WHERE mt.related_id = o.id AND mt.is_active = true) OR EXISTS (SELECT 1 FROM crm_calls cl WHERE cl.related_id = o.id AND cl.is_active = true))`);

      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(
          o.opp_no ILIKE $${idx}
          OR o.title ILIKE $${idx}
          OR COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') ILIKE $${idx}
          OR COALESCE(NULLIF(ct.name,''), NULLIF(o.contact_name,''), '') ILIKE $${idx}
          OR COALESCE(o.next_step,'') ILIKE $${idx}
          OR COALESCE(o.campaign_source,'') ILIKE $${idx}
          OR COALESCE(o.city,'') ILIKE $${idx}
          OR COALESCE(o.address_line,'') ILIKE $${idx}
        )`);
      }

      const sortMap = {
        newest: 'o.created_at DESC',
        oldest: 'o.created_at ASC',
        amount_desc: 'o.value DESC, o.created_at DESC',
        amount_asc: 'o.value ASC, o.created_at DESC',
        closing_asc: 'o.expected_close ASC NULLS LAST, o.created_at DESC',
        name_asc: 'o.title ASC',
        name_desc: 'o.title DESC',
      };
      const orderBy = sortMap[sort] || 'o.created_at DESC';

      const rows = await queryCrmRowsWithRetry(`
        SELECT o.*,
               o.latitude::float AS latitude,
               o.longitude::float AS longitude,
               COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') AS customer_name,
               COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') AS account_display_name,
               COALESCE(NULLIF(ct.name,''), NULLIF(o.contact_name,''), '') AS contact_display_name,
               COALESCE(a.phone, c.phone, '') AS customer_phone,
               COALESCE(a.website, '') AS account_website,
               COALESCE(c.email, '') AS customer_email,
               u.name AS owner_name,
               ROUND((o.value * o.probability) / 100.0, 2)::float AS weighted_value
        FROM crm_opportunities o
        LEFT JOIN crm_accounts a ON a.id = o.account_id
        LEFT JOIN crm_contacts ct ON ct.id = o.contact_id
        LEFT JOIN "Customer" c ON c.id = o.customer_id
        LEFT JOIN "User" u ON u.id = o.owner_id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY ${orderBy}
      `, ...params);
      res.json(rows.map((r) => ({
        ...r,
        deal_no: r.opp_no,
        value: num(r.value),
        amount: num(r.value),
        probability: num(r.probability),
        weighted_value: num(r.weighted_value),
      })));
    } catch (err) { next(err); }
  }

  async getOpportunityById(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [row] = await queryCrmRowsWithRetry(
        `SELECT o.*,
                o.latitude::float AS latitude,
                o.longitude::float AS longitude,
                COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') AS customer_name,
                COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') AS account_display_name,
                COALESCE(NULLIF(ct.name,''), NULLIF(o.contact_name,''), '') AS contact_display_name,
                COALESCE(a.phone, c.phone, '') AS customer_phone,
                COALESCE(a.website, '') AS account_website,
                COALESCE(c.email, '') AS customer_email,
                u.name AS owner_name,
                ROUND((o.value * o.probability) / 100.0, 2)::float AS weighted_value
         FROM crm_opportunities o
         LEFT JOIN crm_accounts a ON a.id = o.account_id
         LEFT JOIN crm_contacts ct ON ct.id = o.contact_id
         LEFT JOIN "Customer" c ON c.id = o.customer_id
         LEFT JOIN "User" u ON u.id = o.owner_id
         WHERE o.id = $1`, id
      );
      if (!row) return res.status(404).json({ message: 'Deal not found.' });
      res.json({
        ...row,
        deal_no: row.opp_no,
        value: num(row.value),
        amount: num(row.value),
        probability: num(row.probability),
        weighted_value: num(row.weighted_value),
      });
    } catch (err) { next(err); }
  }

  async createOpportunity(req, res, next) {
    try {
      await ensureReady();
      const {
        customerId, accountId, accountName, contactId, contactName,
        title, value, amount, stage, probability, expectedClose, ownerId,
        dealType, nextStep, leadSource, campaignSource, description,
        region, productGroup, competitor, notes,
        addressLine, city, state, country, zipCode, latitude, longitude,
      } = req.body;

      const resolvedTitle = String(title || '').trim();
      let resolvedCustomerId = optStr(customerId);
      let resolvedAccountId = optStr(accountId);
      let resolvedAccountName = optStr(accountName);
      let resolvedContactId = optStr(contactId);
      let resolvedContactName = optStr(contactName);

      if (resolvedContactId) {
        const [ct] = await prisma.$queryRawUnsafe(
          `SELECT name, account_id, customer_id FROM crm_contacts WHERE id = $1 LIMIT 1`, resolvedContactId
        ).catch(() => []);
        if (ct) {
          if (!resolvedContactName) resolvedContactName = ct.name;
          if (!resolvedAccountId && ct.account_id) resolvedAccountId = ct.account_id;
          if (!resolvedCustomerId && ct.customer_id) resolvedCustomerId = ct.customer_id;
        }
      }
      if (resolvedAccountId) {
        const [acc] = await prisma.$queryRawUnsafe(
          `SELECT id, account_name, customer_id FROM crm_accounts WHERE id = $1 LIMIT 1`, resolvedAccountId
        ).catch(() => []);
        if (acc) {
          if (!resolvedAccountName) resolvedAccountName = acc.account_name;
          if (!resolvedCustomerId && acc.customer_id) resolvedCustomerId = acc.customer_id;
        }
      } else if (resolvedCustomerId) {
        const [acc] = await prisma.$queryRawUnsafe(
          `SELECT id, account_name FROM crm_accounts WHERE customer_id = $1 AND is_active = true LIMIT 1`, resolvedCustomerId
        ).catch(() => []);
        if (acc) {
          resolvedAccountId = acc.id;
          if (!resolvedAccountName) resolvedAccountName = acc.account_name;
        }
      }
      if (!resolvedAccountName && resolvedCustomerId) {
        const [cust] = await prisma.$queryRawUnsafe(
          `SELECT name FROM "Customer" WHERE id = $1 LIMIT 1`, resolvedCustomerId
        ).catch(() => []);
        if (cust) resolvedAccountName = cust.name;
      }

      if (!resolvedTitle) {
        return res.status(400).json({ message: 'Deal Name is required.' });
      }
      if (!resolvedAccountName && !resolvedAccountId && !resolvedCustomerId) {
        return res.status(400).json({ message: 'Account Name is required.' });
      }

      const st = stage || 'Qualification';
      const isLostStage = ['lost', 'closed lost', 'closed lost to competition'].includes(String(st).toLowerCase());
      const resolvedLostReason = isLostStage ? optStr(req.body?.lostReason) : null;
      if (isLostStage && !resolvedLostReason) {
        return res.status(400).json({ message: 'Lost reason is required when marking a deal as Closed Lost.' });
      }
      const defaultProb = await getStageProbability(st);
      const finalProb = probability !== undefined && probability !== null && String(probability).trim() !== ''
        ? Math.max(0, Math.min(100, num(probability, defaultProb)))
        : defaultProb;
      const dealValue = num(amount !== undefined && amount !== '' ? amount : value, 0);
      const isClosed = ['won', 'lost', 'closed won', 'closed lost', 'closed lost to competition'].includes(String(st).toLowerCase());

      const id = newId();
      const oppNo = await nextCrmNumber('OPP');
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_opportunities (
          id, opp_no, customer_id, account_id, account_name, contact_id, contact_name,
          title, deal_type, next_step, lead_source, campaign_source, description,
          value, stage, probability, expected_close,
          owner_id, region, product_group, competitor, lost_reason, notes,
          address_line, city, state, country, zip_code, latitude, longitude,
          closed_at, created_by, updated_by
        ) VALUES (
          $1,$2,$3,$4,$5,$6,$7,
          $8,$9,$10,$11,$12,$13,
          $14,$15,$16,$17::date,
          $18,$19,$20,$21,$22,$23,
          $24,$25,$26,$27,$28,$29,$30,
          CASE WHEN $31 THEN NOW() ELSE NULL END, $32, $32
        )`,
        id, oppNo, resolvedCustomerId, resolvedAccountId, resolvedAccountName,
        resolvedContactId, resolvedContactName,
        resolvedTitle, optStr(dealType), optStr(nextStep), optStr(leadSource), optStr(campaignSource),
        optStr(description) || optStr(notes),
        dealValue, st, finalProb, toIsoDate(expectedClose) || null,
        ownerId || getUserId(req),
        optStr(region), optStr(productGroup), optStr(competitor), resolvedLostReason, optStr(notes) || optStr(description),
        optStr(addressLine), optStr(city), optStr(state), optStr(country) || 'India', optStr(zipCode),
        optDec(latitude), optDec(longitude),
        isClosed, getUserId(req)
      );
      await logCrmAudit(req, 'Opportunity', id, 'CREATE', `Created Deal ${oppNo}: ${resolvedTitle}`);
      const [created] = await queryCrmRowsWithRetry(
        `SELECT o.*, o.latitude::float AS latitude, o.longitude::float AS longitude,
                COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') AS customer_name,
                COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') AS account_display_name,
                COALESCE(NULLIF(ct.name,''), NULLIF(o.contact_name,''), '') AS contact_display_name,
                u.name AS owner_name,
                ROUND((o.value * o.probability)/100.0, 2)::float AS weighted_value
         FROM crm_opportunities o
         LEFT JOIN crm_accounts a ON a.id = o.account_id
         LEFT JOIN crm_contacts ct ON ct.id = o.contact_id
         LEFT JOIN "Customer" c ON c.id = o.customer_id
         LEFT JOIN "User" u ON u.id = o.owner_id
         WHERE o.id = $1`, id
      );
      res.status(201).json({ ...created, deal_no: created.opp_no, value: num(created.value), amount: num(created.value), probability: num(created.probability), weighted_value: num(created.weighted_value) });
    } catch (err) { next(err); }
  }

  async updateOpportunity(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_opportunities WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Deal not found.' });

      const {
        customerId, accountId, accountName, contactId, contactName,
        title, value, amount, stage, probability, expectedClose, ownerId,
        dealType, nextStep, leadSource, campaignSource, description,
        region, productGroup, competitor, lostReason, notes, isActive,
        addressLine, city, state, country, zipCode, latitude, longitude,
      } = req.body;

      const nextStage = stage !== undefined ? stage : existing.stage;
      const stageLower = String(nextStage || '').toLowerCase();
      const prevStageLower = String(existing.stage || '').toLowerCase();
      const isLostStage = ['lost', 'closed lost', 'closed lost to competition'].includes(stageLower);
      if (isLostStage && stage !== undefined && stageLower !== prevStageLower && !(optStr(lostReason) || existing.lost_reason)) {
        return res.status(400).json({ message: 'Lost reason is required when marking a deal as Closed Lost.' });
      }
      const defaultProb = stage !== undefined ? await getStageProbability(nextStage) : num(existing.probability);
      const prob = probability !== undefined && probability !== null && String(probability).trim() !== ''
        ? Math.max(0, Math.min(100, num(probability, defaultProb)))
        : defaultProb;
      const isClosed = ['won', 'lost', 'closed won', 'closed lost', 'closed lost to competition'].includes(stageLower);
      const nextValue = amount !== undefined && amount !== ''
        ? num(amount, 0)
        : (value !== undefined ? num(value, 0) : num(existing.value));

      let resolvedAccountId = accountId !== undefined ? optStr(accountId) : existing.account_id;
      let resolvedCustomerId = customerId !== undefined ? optStr(customerId) : existing.customer_id;
      let resolvedAccountName = accountName !== undefined ? optStr(accountName) : existing.account_name;
      let resolvedContactId = contactId !== undefined ? optStr(contactId) : existing.contact_id;
      let resolvedContactName = contactName !== undefined ? optStr(contactName) : existing.contact_name;

      if (contactId !== undefined && resolvedContactId) {
        const [ct] = await prisma.$queryRawUnsafe(
          `SELECT name, account_id, customer_id FROM crm_contacts WHERE id = $1 LIMIT 1`, resolvedContactId
        ).catch(() => []);
        if (ct) {
          if (contactName === undefined || !resolvedContactName) resolvedContactName = ct.name;
          if (accountId === undefined && !resolvedAccountId && ct.account_id) resolvedAccountId = ct.account_id;
          if (customerId === undefined && !resolvedCustomerId && ct.customer_id) resolvedCustomerId = ct.customer_id;
        }
      }
      if (accountId !== undefined && resolvedAccountId) {
        const [acc] = await prisma.$queryRawUnsafe(
          `SELECT account_name, customer_id FROM crm_accounts WHERE id = $1 LIMIT 1`, resolvedAccountId
        ).catch(() => []);
        if (acc) {
          if (accountName === undefined || !resolvedAccountName) resolvedAccountName = acc.account_name;
          if (customerId === undefined || (customerId === '' && acc.customer_id)) {
            resolvedCustomerId = acc.customer_id || null;
          }
        }
      } else if (customerId !== undefined && resolvedCustomerId && accountId === undefined) {
        const [acc] = await prisma.$queryRawUnsafe(
          `SELECT id, account_name FROM crm_accounts WHERE customer_id = $1 AND is_active = true LIMIT 1`, resolvedCustomerId
        ).catch(() => []);
        if (acc) {
          resolvedAccountId = acc.id;
          if (accountName === undefined || !resolvedAccountName) resolvedAccountName = acc.account_name;
        } else {
          resolvedAccountId = null;
        }
      } else if (!resolvedAccountId && resolvedCustomerId) {
        const [acc] = await prisma.$queryRawUnsafe(
          `SELECT id, account_name FROM crm_accounts WHERE customer_id = $1 AND is_active = true LIMIT 1`, resolvedCustomerId
        ).catch(() => []);
        if (acc) {
          resolvedAccountId = acc.id;
          if (!resolvedAccountName) resolvedAccountName = acc.account_name;
        }
      }
      if (customerId !== undefined && !resolvedCustomerId && accountId === undefined && existing.customer_id) {
        resolvedAccountId = null;
      }

      await prisma.$executeRawUnsafe(
        `UPDATE crm_opportunities SET
          customer_id = $2, account_id = $3, account_name = $4, contact_id = $5, contact_name = $6,
          title = $7, deal_type = $8, next_step = $9, lead_source = $10, campaign_source = $11, description = $12,
          value = $13, stage = $14, probability = $15, expected_close = $16::date,
          owner_id = $17, region = $18, product_group = $19, competitor = $20, lost_reason = $21,
          notes = $22, address_line = $23, city = $24, state = $25, country = $26, zip_code = $27,
          latitude = $28, longitude = $29,
          closed_at = CASE WHEN $30 THEN COALESCE(closed_at, NOW()) ELSE NULL END,
          is_active = $31, updated_by = $32, updated_at = NOW()
         WHERE id = $1`,
        id,
        resolvedCustomerId,
        resolvedAccountId,
        resolvedAccountName,
        resolvedContactId,
        resolvedContactName,
        title !== undefined ? String(title).trim() : existing.title,
        dealType !== undefined ? optStr(dealType) : existing.deal_type,
        nextStep !== undefined ? optStr(nextStep) : existing.next_step,
        leadSource !== undefined ? optStr(leadSource) : existing.lead_source,
        campaignSource !== undefined ? optStr(campaignSource) : existing.campaign_source,
        description !== undefined ? optStr(description) : existing.description,
        nextValue,
        nextStage, prob,
        expectedClose !== undefined ? toIsoDate(expectedClose) : toIsoDate(existing.expected_close),
        ownerId !== undefined ? (ownerId || null) : existing.owner_id,
        region !== undefined ? (region || null) : existing.region,
        productGroup !== undefined ? (productGroup || null) : existing.product_group,
        competitor !== undefined ? (competitor || null) : existing.competitor,
        isLostStage ? (lostReason || existing.lost_reason) : null,
        notes !== undefined ? (notes || null) : (description !== undefined ? optStr(description) : existing.notes),
        addressLine !== undefined ? optStr(addressLine) : existing.address_line,
        city !== undefined ? optStr(city) : existing.city,
        state !== undefined ? optStr(state) : existing.state,
        country !== undefined ? (optStr(country) || 'India') : existing.country,
        zipCode !== undefined ? optStr(zipCode) : existing.zip_code,
        latitude !== undefined ? optDec(latitude) : existing.latitude,
        longitude !== undefined ? optDec(longitude) : existing.longitude,
        isClosed,
        isActive !== undefined ? Boolean(isActive) : existing.is_active,
        getUserId(req)
      );

      const [updated] = await queryCrmRowsWithRetry(
        `SELECT o.*, o.latitude::float AS latitude, o.longitude::float AS longitude,
                COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') AS customer_name,
                COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') AS account_display_name,
                COALESCE(NULLIF(ct.name,''), NULLIF(o.contact_name,''), '') AS contact_display_name,
                u.name AS owner_name,
                ROUND((o.value * o.probability)/100.0, 2)::float AS weighted_value
         FROM crm_opportunities o
         LEFT JOIN crm_accounts a ON a.id = o.account_id
         LEFT JOIN crm_contacts ct ON ct.id = o.contact_id
         LEFT JOIN "Customer" c ON c.id = o.customer_id
         LEFT JOIN "User" u ON u.id = o.owner_id
         WHERE o.id = $1`, id
      );
      const diffCount = await logFieldChanges(req, 'Opportunity', id, existing, updated, {
        title: 'Deal Name',
        account_name: 'Account Name',
        contact_name: 'Contact Name',
        stage: 'Stage',
        value: 'Amount',
        probability: 'Probability (%)',
        expected_close: 'Closing Date',
        deal_type: 'Type',
        next_step: 'Next Step',
        lead_source: 'Lead Source',
        campaign_source: 'Campaign Source',
        lost_reason: 'Lost Reason',
        address_line: 'Deal Location',
        city: 'City',
        state: 'State',
        owner_id: 'Deal Owner',
        description: 'Description',
      });
      if (diffCount === 0) {
        await logCrmAudit(req, 'Opportunity', id, 'UPDATE', `Updated Deal ${existing.opp_no} -> ${nextStage} (${prob}%)`);
      }
      res.json({ ...updated, deal_no: updated.opp_no, value: num(updated.value), amount: num(updated.value), probability: num(updated.probability), weighted_value: num(updated.weighted_value) });
    } catch (err) { next(err); }
  }

  async deleteOpportunity(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT opp_no FROM crm_opportunities WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Deal not found.' });
      await prisma.$executeRawUnsafe(
        `UPDATE crm_opportunities SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`,
        id, getUserId(req)
      );
      await logCrmAudit(req, 'Opportunity', id, 'DELETE', `Archived Deal ${existing.opp_no}`);
      res.json({ success: true, id });
    } catch (err) { next(err); }
  }

  // ─────────────────────── 5. UNIFIED RECORD DETAIL (OVERVIEW + TIMELINE) ───────────────────────
  async getRecordDetail(req, res, next) {
    try {
      await ensureReady();
      const rawType = String(req.params.entityType || '').toLowerCase();
      const entityId = String(req.params.entityId || '').trim();
      const typeMap = {
        lead: 'Lead',
        leads: 'Lead',
        contact: 'Contact',
        contacts: 'Contact',
        account: 'Account',
        accounts: 'Account',
        campaign: 'Campaign',
        campaigns: 'Campaign',
        deal: 'Opportunity',
        deals: 'Opportunity',
        opportunity: 'Opportunity',
        opportunities: 'Opportunity',
      };
      const entityType = typeMap[rawType];
      if (!entityType) return res.status(400).json({ message: `Unsupported entity type: ${rawType}` });

      let record = null;
      if (entityType === 'Lead') {
        [record] = await queryCrmRowsWithRetry(
          `SELECT l.*, l.annual_revenue::float AS annual_revenue, l.latitude::float AS latitude, l.longitude::float AS longitude,
                  u.name AS owner_name, cu.name AS created_by_name, uu.name AS updated_by_name,
                  a.id AS converted_account_id, a.account_no AS converted_account_no
           FROM crm_leads l
           LEFT JOIN "User" u ON u.id = l.owner_id
           LEFT JOIN "User" cu ON cu.id = l.created_by
           LEFT JOIN "User" uu ON uu.id = l.updated_by
           LEFT JOIN crm_accounts a ON a.customer_id = l.converted_customer_id AND l.converted_customer_id IS NOT NULL
           WHERE l.id = $1`, entityId
        );
      } else if (entityType === 'Contact') {
        [record] = await queryCrmRowsWithRetry(
          `SELECT ct.*, ct.mailing_lat::float AS mailing_lat, ct.mailing_lng::float AS mailing_lng,
                  ct.other_lat::float AS other_lat, ct.other_lng::float AS other_lng,
                  COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), '') AS account_name,
                  a.account_no AS account_no,
                  COALESCE(s.name, ct.vendor_name) AS resolved_vendor_name,
                  u.name AS owner_name, cu.name AS created_by_name, uu.name AS updated_by_name,
                  rt.name AS reporting_to_name, l.lead_no AS lead_no
           FROM crm_contacts ct
           LEFT JOIN crm_accounts a ON a.id = ct.account_id
           LEFT JOIN "Customer" c ON c.id = ct.customer_id
           LEFT JOIN "Supplier" s ON s.id = ct.vendor_id
           LEFT JOIN "User" u ON u.id = ct.owner_id
           LEFT JOIN "User" cu ON cu.id = ct.created_by
           LEFT JOIN "User" uu ON uu.id = ct.updated_by
           LEFT JOIN crm_contacts rt ON rt.id = ct.reporting_to
           LEFT JOIN crm_leads l ON l.id = ct.lead_id
           WHERE ct.id = $1`, entityId
        );
      } else if (entityType === 'Account') {
        [record] = await queryCrmRowsWithRetry(
          `SELECT a.*, a.annual_revenue::float AS annual_revenue,
                  a.billing_lat::float AS billing_lat, a.billing_lng::float AS billing_lng,
                  a.shipping_lat::float AS shipping_lat, a.shipping_lng::float AS shipping_lng,
                  u.name AS owner_name, cu.name AS created_by_name, uu.name AS updated_by_name,
                  pa.account_name AS parent_account_name, c.name AS erp_customer_name
           FROM crm_accounts a
           LEFT JOIN "User" u ON u.id = a.owner_id
           LEFT JOIN "User" cu ON cu.id = a.created_by
           LEFT JOIN "User" uu ON uu.id = a.updated_by
           LEFT JOIN crm_accounts pa ON pa.id = a.parent_account_id
           LEFT JOIN "Customer" c ON c.id = a.customer_id
           WHERE a.id = $1`, entityId
        );
      } else if (entityType === 'Campaign') {
        [record] = await queryCrmRowsWithRetry(
          `SELECT c.*,
                  c.expected_revenue::float AS expected_revenue,
                  c.budgeted_cost::float AS budgeted_cost,
                  c.actual_cost::float AS actual_cost,
                  u.name AS owner_name, cu.name AS created_by_name, uu.name AS updated_by_name,
                  pc.campaign_name AS parent_campaign_name
           FROM crm_campaigns c
           LEFT JOIN "User" u ON u.id = c.owner_id
           LEFT JOIN "User" cu ON cu.id = c.created_by
           LEFT JOIN "User" uu ON uu.id = c.updated_by
           LEFT JOIN crm_campaigns pc ON pc.id = c.parent_campaign_id
           WHERE c.id = $1`, entityId
        );
      } else {
        [record] = await queryCrmRowsWithRetry(
          `SELECT o.*, o.latitude::float AS latitude, o.longitude::float AS longitude,
                  COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') AS customer_name,
                  COALESCE(NULLIF(a.account_name,''), NULLIF(c.name,''), NULLIF(o.account_name,''), '') AS account_display_name,
                  COALESCE(NULLIF(ct.name,''), NULLIF(o.contact_name,''), '') AS contact_display_name,
                  COALESCE(a.phone, c.phone, '') AS customer_phone,
                  COALESCE(a.website, '') AS account_website,
                  COALESCE(c.email, '') AS customer_email,
                  a.account_no AS account_no,
                  ct.contact_no AS contact_no,
                  l.lead_no AS lead_no,
                  u.name AS owner_name, cu.name AS created_by_name, uu.name AS updated_by_name,
                  ROUND((o.value * o.probability) / 100.0, 2)::float AS weighted_value
           FROM crm_opportunities o
           LEFT JOIN crm_accounts a ON a.id = o.account_id
           LEFT JOIN crm_contacts ct ON ct.id = o.contact_id
           LEFT JOIN crm_leads l ON l.id = o.lead_id
           LEFT JOIN "Customer" c ON c.id = o.customer_id
           LEFT JOIN "User" u ON u.id = o.owner_id
           LEFT JOIN "User" cu ON cu.id = o.created_by
           LEFT JOIN "User" uu ON uu.id = o.updated_by
           WHERE o.id = $1`, entityId
        );
        if (record) {
          record = {
            ...record,
            deal_no: record.opp_no,
            value: num(record.value),
            amount: num(record.value),
            probability: num(record.probability),
            weighted_value: num(record.weighted_value),
          };
        }
      }

      if (!record) return res.status(404).json({ message: `${entityType} not found.` });

      const auditTypes = entityType === 'Opportunity' ? ['Opportunity', 'Deal'] : [entityType];
      const [audits, notes, attachments, tasks, meetings, calls, userRows] = await Promise.all([
        prisma.$queryRawUnsafe(
          `SELECT id, entity_type, entity_id, action, summary, before_json, after_json, user_id, user_name, created_at
           FROM crm_audit_logs
           WHERE LOWER(entity_type) = ANY($1::text[]) AND entity_id = $2
           ORDER BY created_at DESC LIMIT 200`,
          auditTypes.map((t) => t.toLowerCase()), entityId
        ).catch(() => []),
        prisma.$queryRawUnsafe(
          `SELECT * FROM crm_notes WHERE LOWER(entity_type) = ANY($1::text[]) AND entity_id = $2 AND is_active = true ORDER BY created_at DESC`,
          auditTypes.map((t) => t.toLowerCase()), entityId
        ).catch(() => []),
        prisma.$queryRawUnsafe(
          `SELECT * FROM crm_attachments WHERE LOWER(entity_type) = ANY($1::text[]) AND entity_id = $2 AND is_active = true ORDER BY created_at DESC`,
          auditTypes.map((t) => t.toLowerCase()), entityId
        ).catch(() => []),
        prisma.$queryRawUnsafe(
          `SELECT t.id, t.task_no, t.subject, t.status, t.priority, t.due_date, t.created_at, t.updated_at, u.name AS owner_name
           FROM crm_tasks t LEFT JOIN "User" u ON u.id = t.owner_id
           WHERE t.is_active = true AND (t.name_id = $1 OR t.related_id = $1)
           ORDER BY t.due_date ASC NULLS LAST, t.created_at DESC LIMIT 50`,
          entityId
        ).catch(() => []),
        prisma.$queryRawUnsafe(
          `SELECT m.id, m.meeting_no, m.title AS subject, m.status, m.start_at, m.end_at, m.location, m.meeting_venue, m.created_at, u.name AS owner_name
           FROM crm_meetings m LEFT JOIN "User" u ON u.id = m.host_id
           WHERE m.is_active = true AND (m.name_id = $1 OR m.related_id = $1)
           ORDER BY m.start_at DESC LIMIT 50`,
          entityId
        ).catch(() => []),
        prisma.$queryRawUnsafe(
          `SELECT cl.id, cl.call_no, cl.subject, cl.call_status AS status, cl.call_type, cl.start_at, cl.duration_minutes, cl.created_at, u.name AS owner_name
           FROM crm_calls cl LEFT JOIN "User" u ON u.id = cl.owner_id
           WHERE cl.is_active = true AND (cl.call_for_id = $1 OR cl.related_id = $1)
           ORDER BY cl.start_at DESC LIMIT 50`,
          entityId
        ).catch(() => []),
        prisma.$queryRawUnsafe(`SELECT id, name FROM "User"`).catch(() => []),
      ]);

      const userNameMap = new Map(userRows.map((u) => [u.id, u.name]));
      const prettifySummary = (row) => {
        const s = String(row.summary || '').trim();
        if (row.action === 'FIELD_UPDATE' && row.after_json?.field === 'owner_id') {
          const fromN = userNameMap.get(row.before_json?.value) || row.before_json?.value || '—';
          const toN = userNameMap.get(row.after_json?.value) || row.after_json?.value || '—';
          return `${row.after_json?.label || 'Owner'} was updated from ${fromN} to ${toN}`;
        }
        return s || `${row.action} performed`;
      };

      // Split open vs closed activities
      const allActivities = [
        ...tasks.map((t) => ({ id: t.id, kind: 'Task', no: t.task_no, subject: t.subject, status: t.status, priority: t.priority, date: t.due_date || t.created_at, createdAt: t.created_at, ownerName: t.owner_name, path: `/crm/tasks/${t.id}/edit` })),
        ...meetings.map((m) => ({ id: m.id, kind: 'Meeting', no: m.meeting_no, subject: m.subject, status: m.status, location: m.location || m.meeting_venue, date: m.start_at || m.created_at, createdAt: m.created_at, ownerName: m.owner_name, path: '/crm/meetings' })),
        ...calls.map((c) => ({ id: c.id, kind: 'Call', no: c.call_no, subject: c.subject, status: c.status, callType: c.call_type, date: c.start_at || c.created_at, createdAt: c.created_at, ownerName: c.owner_name, path: '/crm/calls' })),
      ];
      const closedStatuses = new Set(['completed', 'closed', 'cancelled', 'missed', 'done']);
      const openActivities = allActivities.filter((a) => !closedStatuses.has(String(a.status || '').toLowerCase()));
      const closedActivities = allActivities.filter((a) => closedStatuses.has(String(a.status || '').toLowerCase()));

      // Related Contacts, Related Deals & Child Campaigns
      let relatedContacts = [];
      let relatedDeals = [];
      let childCampaigns = [];
      let campaignMetrics = null;
      if (entityType === 'Account') {
        [relatedDeals, relatedContacts] = await Promise.all([
          prisma.$queryRawUnsafe(
            `SELECT id, opp_no, title, stage, value::float AS value, probability::float AS probability, expected_close
             FROM crm_opportunities
             WHERE is_active = true AND (account_id = $1 OR ($2::text IS NOT NULL AND customer_id = $2))
             ORDER BY created_at DESC LIMIT 30`,
            entityId, record.customer_id || null
          ).catch(() => []),
          prisma.$queryRawUnsafe(
            `SELECT id, contact_no, name, title, role, email, phone, mobile, is_primary
             FROM crm_contacts
             WHERE is_active = true AND (account_id = $1 OR ($2::text IS NOT NULL AND customer_id = $2))
             ORDER BY is_primary DESC, name ASC LIMIT 30`,
            entityId, record.customer_id || null
          ).catch(() => []),
        ]);
      } else if (entityType === 'Contact') {
        relatedDeals = await prisma.$queryRawUnsafe(
          `SELECT id, opp_no, title, stage, value::float AS value, probability::float AS probability, expected_close
           FROM crm_opportunities
           WHERE is_active = true AND (contact_id = $1 OR ($2::text IS NOT NULL AND account_id = $2) OR ($3::text IS NOT NULL AND customer_id = $3))
           ORDER BY created_at DESC LIMIT 30`,
          entityId, record.account_id || null, record.customer_id || null
        ).catch(() => []);
      } else if (entityType === 'Lead' && (record.converted_opportunity_id || record.converted_contact_id)) {
        [relatedDeals, relatedContacts] = await Promise.all([
          record.converted_opportunity_id
            ? prisma.$queryRawUnsafe(
                `SELECT id, opp_no, title, stage, value::float AS value, probability::float AS probability, expected_close
                 FROM crm_opportunities WHERE id = $1`,
                record.converted_opportunity_id
              ).catch(() => [])
            : Promise.resolve([]),
          record.converted_contact_id
            ? prisma.$queryRawUnsafe(
                `SELECT id, contact_no, name, title, email, phone, mobile
                 FROM crm_contacts WHERE id = $1`,
                record.converted_contact_id
              ).catch(() => [])
            : Promise.resolve([]),
        ]);
      } else if (entityType === 'Campaign') {
        const campName = String(record.campaign_name || '').trim();
        const campNo = String(record.campaign_no || '').trim();
        const [dealsRows, childRows, leadCountRows, contactCountRows] = await Promise.all([
          prisma.$queryRawUnsafe(
            `SELECT id, opp_no, title, stage, value::float AS value, probability::float AS probability, expected_close
             FROM crm_opportunities
             WHERE is_active = true AND (LOWER(COALESCE(campaign_source,'')) = LOWER($1) OR campaign_source = $2)
             ORDER BY created_at DESC LIMIT 50`,
            campName, campNo
          ).catch(() => []),
          prisma.$queryRawUnsafe(
            `SELECT id, campaign_no, campaign_name, campaign_type, status, start_date, end_date, actual_cost::float AS actual_cost
             FROM crm_campaigns
             WHERE is_active = true AND parent_campaign_id = $1
             ORDER BY created_at DESC LIMIT 50`,
            entityId
          ).catch(() => []),
          prisma.$queryRawUnsafe(
            `SELECT COUNT(*)::int AS cnt FROM crm_leads
             WHERE is_active = true AND (LOWER(COALESCE(source,'')) = LOWER($1) OR LOWER(COALESCE(description,'')) LIKE LOWER($2))`,
            campName, `%${campNo}%`
          ).catch(() => [{ cnt: 0 }]),
          prisma.$queryRawUnsafe(
            `SELECT COUNT(*)::int AS cnt FROM crm_contacts
             WHERE is_active = true AND (LOWER(COALESCE(lead_source,'')) = LOWER($1) OR LOWER(COALESCE(description,'')) LIKE LOWER($2))`,
            campName, `%${campNo}%`
          ).catch(() => [{ cnt: 0 }]),
        ]);
        relatedDeals = dealsRows || [];
        childCampaigns = childRows || [];
        const lostSet = new Set(['closed lost', 'closed lost to competition', 'lost']);
        const closedDeals = relatedDeals.filter((d) => String(d.stage || '').toLowerCase() === 'closed won');
        const openDeals = relatedDeals.filter((d) => {
          const st = String(d.stage || '').toLowerCase();
          return st !== 'closed won' && !lostSet.has(st);
        });
        const leadsCount = Number(leadCountRows?.[0]?.cnt || 0);
        const contactsCount = Number(contactCountRows?.[0]?.cnt || 0);
        campaignMetrics = {
          leadsCount,
          contactsCount,
          totalCount: leadsCount + contactsCount,
          actualCost: num(record.actual_cost),
          wonRevenue: closedDeals.reduce((s, d) => s + num(d.value), 0),
          closedDealCount: closedDeals.length,
          pipelineValue: openDeals.reduce((s, d) => s + num(d.value), 0),
          openDealCount: openDeals.length,
        };
      }

      // Build unified Timeline (reverse chronological)
      const timeline = [];
      for (const a of audits) {
        const act = String(a.action || '').toUpperCase();
        let kind = 'field_update';
        if (act === 'CREATE' || act === 'IMPORT') kind = 'created';
        else if (act === 'NOTE_ADD') kind = 'note';
        else if (act === 'ATTACHMENT_ADD') kind = 'attachment';
        else if (act === 'CONVERT') kind = 'status';
        else if (act === 'FIELD_UPDATE' && /status|stage/i.test(a.after_json?.label || '')) kind = 'status';
        timeline.push({
          id: `aud-${a.id}`,
          kind,
          category: kind === 'note' || kind === 'attachment' ? 'interaction' : 'history',
          action: act,
          summary: prettifySummary(a),
          fieldLabel: a.after_json?.label || null,
          fromValue: a.before_json?.value ?? null,
          toValue: a.after_json?.value ?? null,
          userName: a.user_name || 'System',
          createdAt: a.created_at,
        });
      }

      // Include historical notes/attachments that pre-date audit logging (dedup by ID when present, else by summary text)
      const auditedNoteIds = new Set(
        audits.filter((a) => String(a.action).toUpperCase() === 'NOTE_ADD' && a.after_json?.noteId).map((a) => a.after_json.noteId)
      );
      const auditedNoteSummaries = new Set(
        audits.filter((a) => String(a.action).toUpperCase() === 'NOTE_ADD' && !a.after_json?.noteId).map((a) => String(a.summary || '').trim())
      );
      for (const n of notes) {
        const expectedSummary = `Note added: "${String(n.body || '').slice(0, 140)}"`;
        if (auditedNoteIds.has(n.id) || auditedNoteSummaries.has(expectedSummary)) continue;
        timeline.push({
          id: `note-${n.id}`,
          kind: 'note',
          category: 'interaction',
          action: 'NOTE_ADD',
          summary: expectedSummary,
          userName: n.created_by_name || 'User',
          createdAt: n.created_at,
        });
      }
      const auditedAttIds = new Set(
        audits.filter((a) => String(a.action).toUpperCase() === 'ATTACHMENT_ADD' && a.after_json?.attachmentId).map((a) => a.after_json.attachmentId)
      );
      const auditedAttSummaries = new Set(
        audits.filter((a) => String(a.action).toUpperCase() === 'ATTACHMENT_ADD' && !a.after_json?.attachmentId).map((a) => String(a.summary || '').trim())
      );
      for (const att of attachments) {
        const expectedSummary = `Attachment uploaded: ${att.file_name}`;
        if (auditedAttIds.has(att.id) || auditedAttSummaries.has(expectedSummary)) continue;
        timeline.push({
          id: `att-${att.id}`,
          kind: 'attachment',
          category: 'interaction',
          action: 'ATTACHMENT_ADD',
          summary: expectedSummary,
          userName: att.created_by_name || 'User',
          createdAt: att.created_at,
        });
      }

      for (const act of allActivities) {
        timeline.push({
          id: `act-${act.kind}-${act.id}`,
          kind: 'activity',
          category: 'interaction',
          action: act.kind.toUpperCase(),
          summary: `${act.kind}: ${act.subject} (${act.status})`,
          userName: act.ownerName || 'User',
          createdAt: act.createdAt || act.date,
          path: act.path,
        });
      }

      // Guarantee a Created entry exists if table had legacy seed row without CREATE audit log
      if (!audits.some((a) => String(a.action).toUpperCase() === 'CREATE') && record.created_at) {
        timeline.push({
          id: `created-${entityId}`,
          kind: 'created',
          category: 'history',
          action: 'CREATE',
          summary: `${entityType === 'Opportunity' ? 'Deal' : entityType} created`,
          userName: record.created_by_name || record.owner_name || 'System',
          createdAt: record.created_at,
        });
      }

      timeline.sort((x, y) => new Date(y.createdAt || 0).getTime() - new Date(x.createdAt || 0).getTime());

      res.json({
        entityType,
        record,
        notes,
        attachments,
        openActivities,
        closedActivities,
        relatedContacts,
        relatedDeals,
        childCampaigns,
        campaignMetrics,
        timeline,
      });
    } catch (err) { next(err); }
  }
}

module.exports = new CrmCoreController();
