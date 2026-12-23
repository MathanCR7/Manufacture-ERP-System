const prisma = require('../../database/prisma');
const { ensureCrmSchema } = require('../../database/migrations/ensure_crm_schema');
const {
  newId,
  num,
  toIsoDate,
  getUserId,
  nextCrmNumber,
  logCrmAudit,
  logFieldChanges,
} = require('./crm.helpers');

let ready = false;
async function ensureReady() {
  if (!ready) {
    await ensureCrmSchema(prisma, false);
    ready = true;
  }
}

const optStr = (v) => {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' || s === '-None-' ? null : s;
};

const optNum = (v) => {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

const optInt = (v) => {
  if (v === undefined || v === null || String(v).trim() === '') return null;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : null;
};

const normalizeCampaignRow = (r) => {
  if (!r) return null;
  return {
    ...r,
    expected_revenue: num(r.expected_revenue),
    budgeted_cost: num(r.budgeted_cost),
    actual_cost: num(r.actual_cost),
    numbers_sent: r.numbers_sent !== null && r.numbers_sent !== undefined ? Number(r.numbers_sent) : null,
    deal_count: Number(r.deal_count || 0),
    won_revenue: num(r.won_revenue),
    pipeline_value: num(r.pipeline_value),
    child_count: Number(r.child_count || 0),
  };
};

const CAMPAIGN_AUDIT_LABELS = {
  campaign_name: 'Campaign Name',
  campaign_type: 'Type',
  status: 'Status',
  start_date: 'Start Date',
  end_date: 'End Date',
  expected_revenue: 'Expected Revenue',
  budgeted_cost: 'Budgeted Cost',
  actual_cost: 'Actual Cost',
  expected_response: 'Expected Response',
  numbers_sent: 'Numbers Sent',
  parent_campaign_id: 'Parent Campaign',
  owner_id: 'Campaign Owner',
  description: 'Description',
};

class CrmCampaignsController {
  async listCampaigns(req, res, next) {
    try {
      await ensureReady();
      const {
        search,
        sort = 'newest',
        systemFilter,
        campaignName,
        ownerId,
        campaignType,
        status,
        startDate,
        endDate,
        minRevenue,
        maxBudget,
        expectedResponse,
        parentCampaignId,
        withDeals,
      } = req.query;

      const where = ['c.is_active = true'];
      const params = [];
      const add = (val) => { params.push(val); return `$${params.length}`; };

      if (search && String(search).trim()) {
        const p = add(`%${String(search).trim()}%`);
        where.push(`(c.campaign_name ILIKE ${p} OR c.campaign_no ILIKE ${p} OR COALESCE(c.campaign_type,'') ILIKE ${p} OR COALESCE(c.status,'') ILIKE ${p} OR COALESCE(u.name,'') ILIKE ${p})`);
      }
      if (campaignName && String(campaignName).trim()) {
        where.push(`c.campaign_name ILIKE ${add(`%${String(campaignName).trim()}%`)}`);
      }
      if (ownerId && String(ownerId).trim()) {
        where.push(`c.owner_id = ${add(String(ownerId).trim())}`);
      }
      if (campaignType && String(campaignType).trim()) {
        where.push(`LOWER(COALESCE(c.campaign_type,'')) = LOWER(${add(String(campaignType).trim())})`);
      }
      if (status && String(status).trim()) {
        where.push(`LOWER(COALESCE(c.status,'')) = LOWER(${add(String(status).trim())})`);
      }
      if (startDate && String(startDate).trim()) {
        where.push(`c.start_date >= ${add(toIsoDate(startDate))}::date`);
      }
      if (endDate && String(endDate).trim()) {
        where.push(`c.end_date <= ${add(toIsoDate(endDate))}::date`);
      }
      if (minRevenue !== undefined && String(minRevenue).trim() !== '' && Number.isFinite(Number(minRevenue))) {
        where.push(`COALESCE(c.expected_revenue, 0) >= ${add(Number(minRevenue))}`);
      }
      if (maxBudget !== undefined && String(maxBudget).trim() !== '' && Number.isFinite(Number(maxBudget))) {
        where.push(`COALESCE(c.budgeted_cost, 0) <= ${add(Number(maxBudget))}`);
      }
      if (expectedResponse && String(expectedResponse).trim()) {
        where.push(`COALESCE(c.expected_response,'') ILIKE ${add(`%${String(expectedResponse).trim()}%`)}`);
      }
      if (parentCampaignId && String(parentCampaignId).trim()) {
        where.push(`c.parent_campaign_id = ${add(String(parentCampaignId).trim())}`);
      }

      const sf = String(systemFilter || '').toLowerCase();
      if (sf === 'active') where.push(`LOWER(COALESCE(c.status,'')) = 'active'`);
      else if (sf === 'planning') where.push(`LOWER(COALESCE(c.status,'')) = 'planning'`);
      else if (sf === 'inactive') where.push(`LOWER(COALESCE(c.status,'')) = 'inactive'`);
      else if (sf === 'complete') where.push(`LOWER(COALESCE(c.status,'')) = 'complete'`);
      else if (sf === 'aborted') where.push(`LOWER(COALESCE(c.status,'')) = 'aborted'`);
      else if (sf === 'has_parent') where.push(`c.parent_campaign_id IS NOT NULL`);

      const orderMap = {
        newest: 'c.created_at DESC',
        oldest: 'c.created_at ASC',
        name_asc: 'LOWER(c.campaign_name) ASC',
        name_desc: 'LOWER(c.campaign_name) DESC',
        start_asc: 'c.start_date ASC NULLS LAST',
        revenue_desc: 'COALESCE(c.expected_revenue,0) DESC',
        cost_desc: 'COALESCE(c.actual_cost,0) DESC',
      };
      const orderBy = orderMap[sort] || orderMap.newest;

      const rows = await prisma.$queryRawUnsafe(
        `SELECT c.*,
                c.expected_revenue::float AS expected_revenue,
                c.budgeted_cost::float AS budgeted_cost,
                c.actual_cost::float AS actual_cost,
                u.name AS owner_name,
                pc.campaign_name AS parent_campaign_name,
                (SELECT COUNT(*)::int FROM crm_campaigns ch WHERE ch.is_active = true AND ch.parent_campaign_id = c.id) AS child_count,
                (SELECT COUNT(*)::int FROM crm_opportunities o
                 WHERE o.is_active = true AND (LOWER(COALESCE(o.campaign_source,'')) = LOWER(c.campaign_name) OR o.campaign_source = c.campaign_no)) AS deal_count,
                (SELECT COALESCE(SUM(o.value),0)::float FROM crm_opportunities o
                 WHERE o.is_active = true AND LOWER(COALESCE(o.stage,'')) = 'closed won'
                   AND (LOWER(COALESCE(o.campaign_source,'')) = LOWER(c.campaign_name) OR o.campaign_source = c.campaign_no)) AS won_revenue,
                (SELECT COALESCE(SUM(o.value),0)::float FROM crm_opportunities o
                 WHERE o.is_active = true AND LOWER(COALESCE(o.stage,'')) NOT IN ('closed won','closed lost','closed lost to competition','lost')
                   AND (LOWER(COALESCE(o.campaign_source,'')) = LOWER(c.campaign_name) OR o.campaign_source = c.campaign_no)) AS pipeline_value
         FROM crm_campaigns c
         LEFT JOIN "User" u ON u.id = c.owner_id
         LEFT JOIN crm_campaigns pc ON pc.id = c.parent_campaign_id
         WHERE ${where.join(' AND ')}
         ORDER BY ${orderBy}`,
        ...params
      );

      let result = (rows || []).map(normalizeCampaignRow);
      if (sf === 'with_deals' || withDeals === 'true') result = result.filter((r) => r.deal_count > 0);
      else if (sf === 'with_revenue') result = result.filter((r) => r.won_revenue > 0 || r.expected_revenue > 0);

      res.json(result);
    } catch (err) {
      next(err);
    }
  }

  async getCampaignById(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [row] = await prisma.$queryRawUnsafe(
        `SELECT c.*,
                c.expected_revenue::float AS expected_revenue,
                c.budgeted_cost::float AS budgeted_cost,
                c.actual_cost::float AS actual_cost,
                u.name AS owner_name,
                cu.name AS created_by_name,
                uu.name AS updated_by_name,
                pc.campaign_name AS parent_campaign_name
         FROM crm_campaigns c
         LEFT JOIN "User" u ON u.id = c.owner_id
         LEFT JOIN "User" cu ON cu.id = c.created_by
         LEFT JOIN "User" uu ON uu.id = c.updated_by
         LEFT JOIN crm_campaigns pc ON pc.id = c.parent_campaign_id
         WHERE c.id = $1`,
        id
      );
      if (!row) return res.status(404).json({ message: 'Campaign not found.' });
      res.json(normalizeCampaignRow(row));
    } catch (err) {
      next(err);
    }
  }

  async createCampaign(req, res, next) {
    try {
      await ensureReady();
      const b = req.body || {};
      const name = optStr(b.campaignName ?? b.campaign_name);
      if (!name) return res.status(400).json({ message: 'Campaign Name is required.' });

      const id = newId();
      const campaignNo = await nextCrmNumber('CMPN');
      const userId = getUserId(req);

      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_campaigns (
          id, campaign_no, campaign_name, owner_id, campaign_type, status,
          start_date, end_date, expected_revenue, budgeted_cost, actual_cost,
          expected_response, numbers_sent, parent_campaign_id, description,
          is_active, created_by, updated_by
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7::date, $8::date, $9, $10, $11,
          $12, $13, $14, $15,
          true, $16, $16
        )`,
        id,
        campaignNo,
        name,
        optStr(b.ownerId ?? b.owner_id) || userId,
        optStr(b.campaignType ?? b.campaign_type ?? b.type),
        optStr(b.status) || 'Planning',
        toIsoDate(b.startDate ?? b.start_date),
        toIsoDate(b.endDate ?? b.end_date),
        optNum(b.expectedRevenue ?? b.expected_revenue) ?? 0,
        optNum(b.budgetedCost ?? b.budgeted_cost) ?? 0,
        optNum(b.actualCost ?? b.actual_cost) ?? 0,
        optStr(b.expectedResponse ?? b.expected_response),
        optInt(b.numbersSent ?? b.numbers_sent),
        optStr(b.parentCampaignId ?? b.parent_campaign_id),
        optStr(b.description),
        userId
      );

      await logCrmAudit(req, 'Campaign', id, 'CREATE', `Created campaign ${campaignNo} (${name})`);

      const [created] = await prisma.$queryRawUnsafe(
        `SELECT c.*,
                c.expected_revenue::float AS expected_revenue,
                c.budgeted_cost::float AS budgeted_cost,
                c.actual_cost::float AS actual_cost,
                u.name AS owner_name,
                pc.campaign_name AS parent_campaign_name
         FROM crm_campaigns c
         LEFT JOIN "User" u ON u.id = c.owner_id
         LEFT JOIN crm_campaigns pc ON pc.id = c.parent_campaign_id
         WHERE c.id = $1`,
        id
      );
      res.status(201).json(normalizeCampaignRow(created));
    } catch (err) {
      next(err);
    }
  }

  async updateCampaign(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_campaigns WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Campaign not found.' });

      const b = req.body || {};
      const nextName = b.campaignName !== undefined || b.campaign_name !== undefined
        ? (optStr(b.campaignName ?? b.campaign_name) || existing.campaign_name)
        : existing.campaign_name;

      const parentIdRaw = b.parentCampaignId !== undefined ? b.parentCampaignId : b.parent_campaign_id;
      const nextParent = parentIdRaw !== undefined ? optStr(parentIdRaw) : existing.parent_campaign_id;
      if (nextParent === id) {
        return res.status(400).json({ message: 'A campaign cannot be its own parent.' });
      }

      await prisma.$executeRawUnsafe(
        `UPDATE crm_campaigns SET
          campaign_name = $2,
          owner_id = $3,
          campaign_type = $4,
          status = $5,
          start_date = $6::date,
          end_date = $7::date,
          expected_revenue = $8,
          budgeted_cost = $9,
          actual_cost = $10,
          expected_response = $11,
          numbers_sent = $12,
          parent_campaign_id = $13,
          description = $14,
          is_active = $15,
          updated_by = $16,
          updated_at = NOW()
         WHERE id = $1`,
        id,
        nextName,
        b.ownerId !== undefined || b.owner_id !== undefined ? optStr(b.ownerId ?? b.owner_id) : existing.owner_id,
        b.campaignType !== undefined || b.campaign_type !== undefined || b.type !== undefined
          ? optStr(b.campaignType ?? b.campaign_type ?? b.type)
          : existing.campaign_type,
        b.status !== undefined ? optStr(b.status) : existing.status,
        b.startDate !== undefined || b.start_date !== undefined ? toIsoDate(b.startDate ?? b.start_date) : toIsoDate(existing.start_date),
        b.endDate !== undefined || b.end_date !== undefined ? toIsoDate(b.endDate ?? b.end_date) : toIsoDate(existing.end_date),
        b.expectedRevenue !== undefined || b.expected_revenue !== undefined
          ? (optNum(b.expectedRevenue ?? b.expected_revenue) ?? 0)
          : num(existing.expected_revenue),
        b.budgetedCost !== undefined || b.budgeted_cost !== undefined
          ? (optNum(b.budgetedCost ?? b.budgeted_cost) ?? 0)
          : num(existing.budgeted_cost),
        b.actualCost !== undefined || b.actual_cost !== undefined
          ? (optNum(b.actualCost ?? b.actual_cost) ?? 0)
          : num(existing.actual_cost),
        b.expectedResponse !== undefined || b.expected_response !== undefined
          ? optStr(b.expectedResponse ?? b.expected_response)
          : existing.expected_response,
        b.numbersSent !== undefined || b.numbers_sent !== undefined
          ? optInt(b.numbersSent ?? b.numbers_sent)
          : existing.numbers_sent,
        nextParent,
        b.description !== undefined ? optStr(b.description) : existing.description,
        b.isActive !== undefined ? Boolean(b.isActive) : existing.is_active,
        getUserId(req)
      );

      const [updated] = await prisma.$queryRawUnsafe(
        `SELECT c.*,
                c.expected_revenue::float AS expected_revenue,
                c.budgeted_cost::float AS budgeted_cost,
                c.actual_cost::float AS actual_cost,
                u.name AS owner_name,
                pc.campaign_name AS parent_campaign_name
         FROM crm_campaigns c
         LEFT JOIN "User" u ON u.id = c.owner_id
         LEFT JOIN crm_campaigns pc ON pc.id = c.parent_campaign_id
         WHERE c.id = $1`,
        id
      );

      const diffCount = await logFieldChanges(req, 'Campaign', id, existing, updated, CAMPAIGN_AUDIT_LABELS);
      if (diffCount === 0) {
        await logCrmAudit(req, 'Campaign', id, 'UPDATE', `Updated campaign ${existing.campaign_no}`);
      }

      // Propagate Campaign Name rename to linked Deals via FK / campaign_source
      if (updated && existing.campaign_name !== updated.campaign_name) {
        await prisma.$executeRawUnsafe(
          `UPDATE crm_opportunities
           SET campaign_id = $1, campaign_source = $2, updated_at = NOW()
           WHERE campaign_id = $1 OR LOWER(COALESCE(campaign_source,'')) = LOWER($3) OR campaign_source = $4`,
          id, updated.campaign_name, existing.campaign_name, existing.campaign_no
        ).catch(() => {});
      }

      res.json(normalizeCampaignRow(updated));
    } catch (err) {
      next(err);
    }
  }

  async deactivateCampaign(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT campaign_no, campaign_name FROM crm_campaigns WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Campaign not found.' });
      await prisma.$executeRawUnsafe(
        `UPDATE crm_campaigns SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`,
        id,
        getUserId(req)
      );
      await logCrmAudit(req, 'Campaign', id, 'DELETE', `Archived campaign ${existing.campaign_no} (${existing.campaign_name})`);
      res.json({ success: true, id });
    } catch (err) {
      next(err);
    }
  }
}

module.exports = new CrmCampaignsController();
