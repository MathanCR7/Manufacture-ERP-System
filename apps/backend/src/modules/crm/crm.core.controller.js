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
  getStageProbability,
  fetchLiveCustomerMap,
} = require('./crm.helpers');

let schemaBootPromise = null;
async function ensureReady() {
  if (!schemaBootPromise) {
    schemaBootPromise = ensureCrmSchema(prisma, false).catch((err) => {
      schemaBootPromise = null;
      throw err;
    });
  }
  await schemaBootPromise;
}

class CrmCoreController {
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
      const { search, status, source, industry, ownerId, includeInactive } = req.query;
      const where = [];
      const params = [];
      if (includeInactive !== 'true') where.push('l.is_active = true');
      if (status) { params.push(status); where.push(`l.status = $${params.length}`); }
      if (source) { params.push(source); where.push(`l.source = $${params.length}`); }
      if (industry) { params.push(industry); where.push(`l.industry = $${params.length}`); }
      if (ownerId) { params.push(ownerId); where.push(`l.owner_id = $${params.length}`); }
      else if (!isSalesHeadOrAdmin(req.user?.role)) {
        params.push(getUserId(req));
        where.push(`l.owner_id = $${params.length}`);
      }
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(l.lead_no ILIKE $${idx} OR l.company_name ILIKE $${idx} OR l.contact_person ILIKE $${idx} OR COALESCE(l.phone,'') ILIKE $${idx} OR COALESCE(l.email,'') ILIKE $${idx} OR COALESCE(l.city,'') ILIKE $${idx})`);
      }
      const sql = `
        SELECT l.*, u.name AS owner_name, cu.name AS created_by_name
        FROM crm_leads l
        LEFT JOIN "User" u ON u.id = l.owner_id
        LEFT JOIN "User" cu ON cu.id = l.created_by
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY l.created_at DESC
      `;
      const rows = await prisma.$queryRawUnsafe(sql, ...params);
      res.json(rows);
    } catch (err) {
      next(err);
    }
  }

  async createLead(req, res, next) {
    try {
      await ensureReady();
      const {
        companyName, contactPerson, phone, email, city, state,
        industry, source, productInterest, ownerId, status,
        nextFollowUp, dropReason, notes,
      } = req.body;

      if (!String(companyName || '').trim() || !String(contactPerson || '').trim()) {
        return res.status(400).json({ message: 'Company name and contact person are required.' });
      }
      if (!String(phone || '').trim() && !String(email || '').trim()) {
        return res.status(400).json({ message: 'Provide either a phone number or email address.' });
      }
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email).trim())) {
        return res.status(400).json({ message: 'Invalid email format.' });
      }
      if (status === 'Dropped' && !dropReason) {
        return res.status(400).json({ message: 'Drop reason is required when status is Dropped.' });
      }

      // Check duplicate warning (non-blocking info returned)
      const dupes = await prisma.$queryRawUnsafe(
        `SELECT lead_no, company_name FROM crm_leads WHERE is_active = true AND LOWER(TRIM(company_name)) = LOWER(TRIM($1)) LIMIT 3`,
        String(companyName)
      );

      const id = newId();
      const leadNo = await nextCrmNumber('LD');
      const finalOwner = ownerId || getUserId(req);
      const finalStatus = status || 'New';
      const followDate = toIsoDate(nextFollowUp);

      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_leads (
          id, lead_no, company_name, contact_person, phone, email, city, state,
          industry, source, product_interest, owner_id, status, next_follow_up,
          drop_reason, notes, created_by, updated_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::date,$15,$16,$17,$17)`,
        id, leadNo, String(companyName).trim(), String(contactPerson).trim(),
        phone ? String(phone).trim() : null,
        email ? String(email).trim().toLowerCase() : null,
        city ? String(city).trim() : null,
        state ? String(state).trim() : null,
        industry || 'Other',
        source || 'Website',
        productInterest ? String(productInterest).trim() : null,
        finalOwner,
        finalStatus,
        followDate,
        finalStatus === 'Dropped' ? (dropReason || null) : null,
        notes ? String(notes).trim() : null,
        getUserId(req)
      );

      // Auto-create Activity when nextFollowUp is provided (PDF rule)
      if (followDate && !['Converted', 'Dropped'].includes(finalStatus)) {
        const actNo = await nextCrmNumber('ACT');
        await prisma.$executeRawUnsafe(
          `INSERT INTO crm_activities (id, act_no, activity_type, related_type, related_id, related_label, subject, due_at, assigned_to, priority, status, created_by, updated_by)
           VALUES ($1,$2,'Call','Lead',$3,$4,$5,$6::timestamptz,$7,'Normal','Open',$8,$8)`,
          newId(), actNo, id, `${leadNo} · ${String(companyName).trim()}`,
          `Follow up with ${String(contactPerson).trim()}`,
          `${followDate}T10:00:00+05:30`, finalOwner, getUserId(req)
        );
      }

      await logCrmAudit(req, 'Lead', id, 'CREATE', `Created lead ${leadNo} (${String(companyName).trim()})`);
      const [created] = await prisma.$queryRawUnsafe(`SELECT l.*, u.name AS owner_name FROM crm_leads l LEFT JOIN "User" u ON u.id = l.owner_id WHERE l.id = $1`, id);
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

      const {
        companyName, contactPerson, phone, email, city, state,
        industry, source, productInterest, ownerId, status,
        nextFollowUp, dropReason, notes, isActive,
      } = req.body;

      const nextStatus = status !== undefined ? status : existing.status;
      if (nextStatus === 'Dropped' && !(dropReason || existing.drop_reason)) {
        return res.status(400).json({ message: 'Drop reason is required when dropping a lead.' });
      }
      const nextFollow = nextFollowUp !== undefined ? toIsoDate(nextFollowUp) : toIsoDate(existing.next_follow_up);

      await prisma.$executeRawUnsafe(
        `UPDATE crm_leads SET
          company_name = $2, contact_person = $3, phone = $4, email = $5,
          city = $6, state = $7, industry = $8, source = $9, product_interest = $10,
          owner_id = $11, status = $12, next_follow_up = $13::date, drop_reason = $14,
          notes = $15, is_active = $16, updated_by = $17, updated_at = NOW()
         WHERE id = $1`,
        id,
        companyName !== undefined ? String(companyName).trim() : existing.company_name,
        contactPerson !== undefined ? String(contactPerson).trim() : existing.contact_person,
        phone !== undefined ? (phone ? String(phone).trim() : null) : existing.phone,
        email !== undefined ? (email ? String(email).trim().toLowerCase() : null) : existing.email,
        city !== undefined ? (city || null) : existing.city,
        state !== undefined ? (state || null) : existing.state,
        industry !== undefined ? industry : existing.industry,
        source !== undefined ? source : existing.source,
        productInterest !== undefined ? (productInterest || null) : existing.product_interest,
        ownerId !== undefined ? (ownerId || null) : existing.owner_id,
        nextStatus,
        nextFollow,
        nextStatus === 'Dropped' ? (dropReason || existing.drop_reason) : null,
        notes !== undefined ? (notes || null) : existing.notes,
        isActive !== undefined ? Boolean(isActive) : existing.is_active,
        getUserId(req)
      );

      await logCrmAudit(req, 'Lead', id, 'UPDATE', `Updated lead ${existing.lead_no} (status: ${nextStatus})`);
      const [updated] = await prisma.$queryRawUnsafe(`SELECT l.*, u.name AS owner_name FROM crm_leads l LEFT JOIN "User" u ON u.id = l.owner_id WHERE l.id = $1`, id);
      res.json(updated);
    } catch (err) {
      next(err);
    }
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

      const { existingCustomerId, opportunityTitle, estimatedValue, expectedClose, productGroup } = req.body || {};

      let customerId = existingCustomerId || null;
      if (!customerId) {
        // Match existing live customer by name first to avoid duplicates
        const matched = await prisma.$queryRawUnsafe(
          `SELECT id FROM "Customer" WHERE LOWER(TRIM(name)) = LOWER(TRIM($1)) LIMIT 1`,
          lead.company_name
        );
        if (matched[0]) {
          customerId = matched[0].id;
        } else {
          const createdCust = await prisma.customer.create({
            data: {
              name: lead.company_name,
              contactPerson: lead.contact_person,
              phone: lead.phone || null,
              email: lead.email || null,
              address: [lead.city, lead.state].filter(Boolean).join(', ') || null,
              customerType: 'B2B',
              status: 'ACTIVE',
              addedBy: getUserId(req),
            },
          });
          customerId = createdCust.id;
        }
      }

      // Ensure CRM Customer Profile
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

      // Create CRM Contact from Lead
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_contacts (id, customer_id, name, role, phone, email, is_primary, notes, created_by, updated_by)
         VALUES ($1,$2,$3,'Primary Contact',$4,$5,true,$6,$7,$7)`,
        newId(), customerId, lead.contact_person, lead.phone || null, lead.email || null,
        `Converted from ${lead.lead_no}`, getUserId(req)
      );

      // Create Opportunity from Lead
      const oppId = newId();
      const oppNo = await nextCrmNumber('OPP');
      const prob = await getStageProbability('Qualification');
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_opportunities (
          id, opp_no, customer_id, lead_id, title, value, stage, probability,
          expected_close, owner_id, region, product_group, notes, created_by, updated_by
        ) VALUES ($1,$2,$3,$4,$5,$6,'Qualification',$7,$8::date,$9,$10,$11,$12,$13,$13)`,
        oppId, oppNo, customerId, lead.id,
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
        `UPDATE crm_leads SET status = 'Converted', converted_customer_id = $2, converted_opportunity_id = $3,
         converted_at = NOW(), updated_by = $4, updated_at = NOW() WHERE id = $1`,
        id, customerId, oppId, getUserId(req)
      );

      await logCrmAudit(req, 'Lead', id, 'CONVERT', `Converted ${lead.lead_no} -> Customer ${customerId} & Opportunity ${oppNo}`);
      res.json({ ok: true, customerId, opportunityId: oppId, oppNo });
    } catch (err) {
      next(err);
    }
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

  // ─────────────────────── 4. OPPORTUNITIES ───────────────────────
  async listOpportunities(req, res, next) {
    try {
      await ensureReady();
      const { search, stage, ownerId, includeInactive } = req.query;
      const where = [];
      const params = [];
      if (includeInactive !== 'true') where.push('o.is_active = true');
      if (stage) { params.push(stage); where.push(`o.stage = $${params.length}`); }
      if (ownerId) { params.push(ownerId); where.push(`o.owner_id = $${params.length}`); }
      else if (!isSalesHeadOrAdmin(req.user?.role)) {
        params.push(getUserId(req));
        where.push(`o.owner_id = $${params.length}`);
      }
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(o.opp_no ILIKE $${idx} OR o.title ILIKE $${idx} OR COALESCE(c.name,'') ILIKE $${idx})`);
      }
      const rows = await prisma.$queryRawUnsafe(`
        SELECT o.*, c.name AS customer_name, u.name AS owner_name,
               ROUND((o.value * o.probability) / 100.0, 2)::float AS weighted_value
        FROM crm_opportunities o
        LEFT JOIN "Customer" c ON c.id = o.customer_id
        LEFT JOIN "User" u ON u.id = o.owner_id
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY o.created_at DESC
      `, ...params);
      res.json(rows.map((r) => ({ ...r, value: num(r.value), probability: num(r.probability), weighted_value: num(r.weighted_value) })));
    } catch (err) { next(err); }
  }

  async createOpportunity(req, res, next) {
    try {
      await ensureReady();
      const { customerId, title, value, stage, expectedClose, ownerId, region, productGroup, competitor, notes } = req.body;
      if (!customerId || !String(title || '').trim()) {
        return res.status(400).json({ message: 'Customer and title are required.' });
      }
      const st = stage || 'Qualification';
      const prob = await getStageProbability(st);
      const id = newId();
      const oppNo = await nextCrmNumber('OPP');
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_opportunities (id, opp_no, customer_id, title, value, stage, probability, expected_close, owner_id, region, product_group, competitor, notes, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::date,$9,$10,$11,$12,$13,$14,$14)`,
        id, oppNo, customerId, String(title).trim(), num(value, 0), st, prob,
        toIsoDate(expectedClose) || null, ownerId || getUserId(req),
        region || null, productGroup || null, competitor || null, notes || null, getUserId(req)
      );
      await logCrmAudit(req, 'Opportunity', id, 'CREATE', `Created ${oppNo}: ${String(title).trim()}`);
      const [created] = await prisma.$queryRawUnsafe(
        `SELECT o.*, c.name AS customer_name, u.name AS owner_name, ROUND((o.value * o.probability)/100.0, 2)::float AS weighted_value
         FROM crm_opportunities o LEFT JOIN "Customer" c ON c.id = o.customer_id LEFT JOIN "User" u ON u.id = o.owner_id WHERE o.id = $1`, id
      );
      res.status(201).json(created);
    } catch (err) { next(err); }
  }

  async updateOpportunity(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_opportunities WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Opportunity not found.' });

      const { title, value, stage, expectedClose, ownerId, region, productGroup, competitor, lostReason, notes, isActive } = req.body;
      const nextStage = stage !== undefined ? stage : existing.stage;
      if (nextStage === 'Lost' && !(lostReason || existing.lost_reason)) {
        return res.status(400).json({ message: 'Lost reason is required when marking an opportunity as Lost.' });
      }
      const prob = stage !== undefined ? await getStageProbability(nextStage) : num(existing.probability);
      const isClosed = ['Won', 'Lost'].includes(nextStage);

      await prisma.$executeRawUnsafe(
        `UPDATE crm_opportunities SET
          title = $2, value = $3, stage = $4, probability = $5, expected_close = $6::date,
          owner_id = $7, region = $8, product_group = $9, competitor = $10, lost_reason = $11,
          notes = $12, closed_at = CASE WHEN $13 THEN COALESCE(closed_at, NOW()) ELSE NULL END,
          is_active = $14, updated_by = $15, updated_at = NOW()
         WHERE id = $1`,
        id,
        title !== undefined ? String(title).trim() : existing.title,
        value !== undefined ? num(value, 0) : num(existing.value),
        nextStage, prob,
        expectedClose !== undefined ? toIsoDate(expectedClose) : toIsoDate(existing.expected_close),
        ownerId !== undefined ? (ownerId || null) : existing.owner_id,
        region !== undefined ? (region || null) : existing.region,
        productGroup !== undefined ? (productGroup || null) : existing.product_group,
        competitor !== undefined ? (competitor || null) : existing.competitor,
        nextStage === 'Lost' ? (lostReason || existing.lost_reason) : null,
        notes !== undefined ? (notes || null) : existing.notes,
        isClosed,
        isActive !== undefined ? Boolean(isActive) : existing.is_active,
        getUserId(req)
      );

      await logCrmAudit(req, 'Opportunity', id, 'UPDATE', `Updated ${existing.opp_no} -> ${nextStage} (${prob}%)`);
      const [updated] = await prisma.$queryRawUnsafe(
        `SELECT o.*, c.name AS customer_name, u.name AS owner_name, ROUND((o.value * o.probability)/100.0, 2)::float AS weighted_value
         FROM crm_opportunities o LEFT JOIN "Customer" c ON c.id = o.customer_id LEFT JOIN "User" u ON u.id = o.owner_id WHERE o.id = $1`, id
      );
      res.json(updated);
    } catch (err) { next(err); }
  }
}

module.exports = new CrmCoreController();
