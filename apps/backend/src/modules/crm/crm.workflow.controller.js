const prisma = require('../../database/prisma');
const { ensureCrmSchema } = require('../../database/migrations/ensure_crm_schema');
const {
  newId,
  num,
  round2,
  toIsoDate,
  getUserId,
  nextCrmNumber,
  logCrmAudit,
  getStageProbability,
  resolveMarginApprover,
  safeJsonArray,
} = require('./crm.helpers');

let ready = false;
async function ensureReady() {
  if (!ready) {
    await ensureCrmSchema(prisma, false);
    ready = true;
  }
}

function computeCostingTotals(body) {
  const orderQty = Math.max(1, num(body.orderQty, 1));
  const bomLines = safeJsonArray(body.bomLines).map((l) => {
    const wt = num(l.weight, 0);
    const scrap = num(l.scrapPct, 0);
    const rate = num(l.rate, 0);
    const lineCost = round2(wt * (1 + scrap / 100) * rate);
    return { ...l, weight: wt, scrapPct: scrap, rate, costPerPiece: lineCost };
  });
  const routingLines = safeJsonArray(body.routingLines).map((l) => {
    const cycleMin = num(l.cycleTimeMin, 0);
    const hourlyRate = num(l.hourlyRate, 0);
    const lineCost = round2((cycleMin / 60) * hourlyRate);
    return { ...l, cycleTimeMin: cycleMin, hourlyRate, costPerPiece: lineCost };
  });
  const materialCost = round2(bomLines.reduce((s, l) => s + num(l.costPerPiece), 0));
  const machiningCost = round2(routingLines.reduce((s, l) => s + num(l.costPerPiece), 0));
  const finishingCost = round2(num(body.finishingCost, 0));
  const toolingCost = round2(num(body.toolingCost, 0));
  const toolingMode = body.toolingMode === 'Separate' ? 'Separate' : 'Amortized';
  const toolingPerPiece = toolingMode === 'Amortized' ? round2(toolingCost / orderQty) : 0;
  const overheadCost = round2(num(body.overheadCost, 0));
  const packingCost = round2(num(body.packingCost, 0));
  const totalCostPerPiece = round2(materialCost + machiningCost + finishingCost + toolingPerPiece + overheadCost + packingCost);
  return {
    orderQty, bomLines, routingLines, materialCost, machiningCost, finishingCost,
    toolingCost, toolingMode, toolingPerPiece, overheadCost, packingCost, totalCostPerPiece,
  };
}

function computeQuoteTotals(linesInput, toolingChargeInput = 0) {
  let subtotal = 0;
  let taxTotal = 0;
  let totalCost = 0;
  const lines = safeJsonArray(linesInput).map((l) => {
    const qty = num(l.qty, 0);
    const rate = num(l.rate, 0);
    const unitCost = num(l.unitCost, 0);
    const discountPct = num(l.discountPct, 0);
    const gstRate = num(l.gstRate, 18);
    const gross = qty * rate;
    const taxable = round2(gross - (gross * discountPct) / 100);
    const taxAmount = round2((taxable * gstRate) / 100);
    const lineTotal = round2(taxable + taxAmount);
    subtotal += taxable;
    taxTotal += taxAmount;
    totalCost += qty * unitCost;
    return { ...l, qty, rate, unitCost, discountPct, gstRate, taxable, taxAmount, lineTotal };
  });
  const toolingCharge = round2(num(toolingChargeInput, 0));
  subtotal = round2(subtotal);
  taxTotal = round2(taxTotal);
  const grandTotal = round2(subtotal + taxTotal + toolingCharge);
  const marginPct = subtotal > 0 && totalCost > 0 ? round2(((subtotal - totalCost) / subtotal) * 100) : 100;
  return { lines, toolingCharge, subtotal, taxTotal, grandTotal, marginPct };
}

class CrmWorkflowController {
  // ─────────────────────── 5. ENQUIRIES / RFQs ───────────────────────
  async listEnquiries(req, res, next) {
    try {
      await ensureReady();
      const { search, status, customerId } = req.query;
      const where = ['e.is_active = true'];
      const params = [];
      if (status) { params.push(status); where.push(`e.status = $${params.length}`); }
      if (customerId) { params.push(customerId); where.push(`e.customer_id = $${params.length}`); }
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(e.enq_no ILIKE $${idx} OR COALESCE(c.name,'') ILIKE $${idx} OR e.items::text ILIKE $${idx})`);
      }
      const rows = await prisma.$queryRawUnsafe(`
        SELECT e.*, c.name AS customer_name, ct.name AS contact_name,
               o.opp_no, s.name AS supplier_name, u.name AS owner_name
        FROM crm_enquiries e
        LEFT JOIN "Customer" c ON c.id = e.customer_id
        LEFT JOIN crm_contacts ct ON ct.id = e.contact_id
        LEFT JOIN crm_opportunities o ON o.id = e.opportunity_id
        LEFT JOIN "Supplier" s ON s.id = e.supplier_id
        LEFT JOIN "User" u ON u.id = e.owner_id
        WHERE ${where.join(' AND ')}
        ORDER BY e.created_at DESC
      `, ...params);
      res.json(rows);
    } catch (err) { next(err); }
  }

  async createEnquiry(req, res, next) {
    try {
      await ensureReady();
      const {
        customerId, contactId, opportunityId, supplierId, enqDate,
        quoteDueDate, requiredDeliveryDate, finishToleranceTests,
        drawingRevision, items, drawings, notes, ownerId,
      } = req.body;
      if (!customerId) return res.status(400).json({ message: 'Customer is required.' });
      const cleanItems = safeJsonArray(items).filter((i) => String(i.description || '').trim());
      if (cleanItems.length === 0) return res.status(400).json({ message: 'Add at least one enquiry line item.' });

      let finalOppId = opportunityId || null;
      if (!finalOppId) {
        // PDF rule: Auto-create Opportunity if left blank
        const oppNo = await nextCrmNumber('OPP');
        finalOppId = newId();
        const prob = await getStageProbability('Qualification');
        await prisma.$executeRawUnsafe(
          `INSERT INTO crm_opportunities (id, opp_no, customer_id, title, value, stage, probability, expected_close, owner_id, created_by, updated_by)
           VALUES ($1,$2,$3,$4,0,'Qualification',$5,$6::date,$7,$8,$8)`,
          finalOppId, oppNo, customerId, cleanItems[0].description, prob,
          toIsoDate(quoteDueDate) || null, ownerId || getUserId(req), getUserId(req)
        );
      }

      const id = newId();
      const enqNo = await nextCrmNumber('ENQ');
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_enquiries (
          id, enq_no, enq_date, customer_id, contact_id, opportunity_id, supplier_id,
          quote_due_date, required_delivery_date, finish_tolerance_tests, drawing_revision,
          items, drawings, status, notes, owner_id, created_by, updated_by
        ) VALUES ($1,$2,COALESCE($3::date, CURRENT_DATE),$4,$5,$6,$7,$8::date,$9::date,$10,$11,$12::jsonb,$13::jsonb,'Open',$14,$15,$16,$16)`,
        id, enqNo, toIsoDate(enqDate), customerId, contactId || null, finalOppId, supplierId || null,
        toIsoDate(quoteDueDate), toIsoDate(requiredDeliveryDate), finishToleranceTests || null,
        drawingRevision || 'A', JSON.stringify(cleanItems), JSON.stringify(safeJsonArray(drawings)),
        notes || null, ownerId || getUserId(req), getUserId(req)
      );
      await logCrmAudit(req, 'Enquiry', id, 'CREATE', `Created ${enqNo} with ${cleanItems.length} item(s)`);
      const [created] = await prisma.$queryRawUnsafe(`SELECT e.*, c.name AS customer_name FROM crm_enquiries e LEFT JOIN "Customer" c ON c.id = e.customer_id WHERE e.id = $1`, id);
      res.status(201).json(created);
    } catch (err) { next(err); }
  }

  async updateEnquiry(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_enquiries WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Enquiry not found.' });

      const { status, regretReason, drawingRevision, drawings, items, quoteDueDate, requiredDeliveryDate, finishToleranceTests, supplierId, notes, isActive } = req.body;
      const revChanged = drawingRevision && String(drawingRevision) !== String(existing.drawing_revision);

      await prisma.$executeRawUnsafe(
        `UPDATE crm_enquiries SET
          status = $2, regret_reason = $3, drawing_revision = $4, drawings = $5::jsonb,
          items = $6::jsonb, quote_due_date = $7::date, required_delivery_date = $8::date,
          finish_tolerance_tests = $9, supplier_id = $10, notes = $11, is_active = $12,
          updated_by = $13, updated_at = NOW()
         WHERE id = $1`,
        id,
        status || existing.status,
        regretReason !== undefined ? regretReason : existing.regret_reason,
        drawingRevision || existing.drawing_revision,
        JSON.stringify(drawings !== undefined ? safeJsonArray(drawings) : safeJsonArray(existing.drawings)),
        JSON.stringify(items !== undefined ? safeJsonArray(items) : safeJsonArray(existing.items)),
        quoteDueDate !== undefined ? toIsoDate(quoteDueDate) : toIsoDate(existing.quote_due_date),
        requiredDeliveryDate !== undefined ? toIsoDate(requiredDeliveryDate) : toIsoDate(existing.required_delivery_date),
        finishToleranceTests !== undefined ? finishToleranceTests : existing.finish_tolerance_tests,
        supplierId !== undefined ? (supplierId || null) : existing.supplier_id,
        notes !== undefined ? notes : existing.notes,
        isActive !== undefined ? Boolean(isActive) : existing.is_active,
        getUserId(req)
      );

      // PDF rule: New drawing revision flags linked quotes!
      if (revChanged) {
        await prisma.$executeRawUnsafe(
          `UPDATE crm_quotations SET drawing_flagged = true, updated_at = NOW() WHERE enquiry_id = $1 AND is_active = true`,
          id
        );
      }

      await logCrmAudit(req, 'Enquiry', id, 'UPDATE', `Updated ${existing.enq_no} (${status || existing.status}${revChanged ? `, rev ${drawingRevision}` : ''})`);
      const [updated] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_enquiries WHERE id = $1`, id);
      res.json(updated);
    } catch (err) { next(err); }
  }

  async sendEnquiryForFeasibility(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [enq] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_enquiries WHERE id = $1`, id);
      if (!enq) return res.status(404).json({ message: 'Enquiry not found.' });

      await prisma.$executeRawUnsafe(`UPDATE crm_enquiries SET status = 'In feasibility', updated_by = $2, updated_at = NOW() WHERE id = $1`, id, getUserId(req));
      if (enq.opportunity_id) {
        const prob = await getStageProbability('Feasibility');
        await prisma.$executeRawUnsafe(`UPDATE crm_opportunities SET stage = 'Feasibility', probability = $2, updated_at = NOW() WHERE id = $1 AND stage = 'Qualification'`, enq.opportunity_id, prob);
      }

      const [existingFc] = await prisma.$queryRawUnsafe(`SELECT id, costing_no FROM crm_costings WHERE enquiry_id = $1 AND is_active = true LIMIT 1`, id);
      if (existingFc) {
        return res.json({ ok: true, costingId: existingFc.id, costingNo: existingFc.costing_no });
      }
      const firstItem = safeJsonArray(enq.items)[0] || {};
      const fcId = newId();
      const fcNo = await nextCrmNumber('FC');
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_costings (id, costing_no, enquiry_id, customer_id, order_qty, feasible, approval_status, prepared_by, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,'Yes','Draft',$6,$6,$6)`,
        fcId, fcNo, id, enq.customer_id, Math.max(1, num(firstItem.qty, 1)), getUserId(req)
      );
      await logCrmAudit(req, 'Enquiry', id, 'SEND_FEASIBILITY', `Sent ${enq.enq_no} to costing ${fcNo}`);
      res.status(201).json({ ok: true, costingId: fcId, costingNo: fcNo });
    } catch (err) { next(err); }
  }

  // ─────────────────────── 6. FEASIBILITY & COSTING ───────────────────────
  async listCostings(req, res, next) {
    try {
      await ensureReady();
      const { approvalStatus, search } = req.query;
      const where = ['fc.is_active = true'];
      const params = [];
      if (approvalStatus) { params.push(approvalStatus); where.push(`fc.approval_status = $${params.length}`); }
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(fc.costing_no ILIKE $${idx} OR COALESCE(e.enq_no,'') ILIKE $${idx} OR COALESCE(c.name,'') ILIKE $${idx})`);
      }
      const rows = await prisma.$queryRawUnsafe(`
        SELECT fc.*, e.enq_no, c.name AS customer_name, u.name AS prepared_by_name, au.name AS approved_by_name
        FROM crm_costings fc
        LEFT JOIN crm_enquiries e ON e.id = fc.enquiry_id
        LEFT JOIN "Customer" c ON c.id = fc.customer_id
        LEFT JOIN "User" u ON u.id = fc.prepared_by
        LEFT JOIN "User" au ON au.id = fc.approved_by
        WHERE ${where.join(' AND ')}
        ORDER BY fc.created_at DESC
      `, ...params);
      res.json(rows.map((r) => ({
        ...r,
        order_qty: num(r.order_qty),
        material_cost: num(r.material_cost),
        machining_cost: num(r.machining_cost),
        finishing_cost: num(r.finishing_cost),
        tooling_cost: num(r.tooling_cost),
        tooling_per_piece: num(r.tooling_per_piece),
        overhead_cost: num(r.overhead_cost),
        packing_cost: num(r.packing_cost),
        total_cost_per_piece: num(r.total_cost_per_piece),
      })));
    } catch (err) { next(err); }
  }

  async createCosting(req, res, next) {
    try {
      await ensureReady();
      const { enquiryId, customerId, feasible, deviationNotes, capacityCheck, leadTimeDays, notes } = req.body;
      if (!enquiryId) return res.status(400).json({ message: 'Enquiry is required for costing.' });
      const calc = computeCostingTotals(req.body);
      const id = newId();
      const fcNo = await nextCrmNumber('FC');
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_costings (
          id, costing_no, enquiry_id, customer_id, feasible, deviation_notes,
          bom_lines, routing_lines, order_qty, material_cost, machining_cost,
          finishing_cost, tooling_cost, tooling_mode, tooling_per_piece,
          overhead_cost, packing_cost, total_cost_per_piece, capacity_check,
          lead_time_days, approval_status, prepared_by, notes, created_by, updated_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'Draft',$21,$22,$21,$21)`,
        id, fcNo, enquiryId, customerId || null, feasible || 'Yes', deviationNotes || null,
        JSON.stringify(calc.bomLines), JSON.stringify(calc.routingLines),
        calc.orderQty, calc.materialCost, calc.machiningCost, calc.finishingCost,
        calc.toolingCost, calc.toolingMode, calc.toolingPerPiece, calc.overheadCost,
        calc.packingCost, calc.totalCostPerPiece, capacityCheck || 'Available',
        Math.max(1, parseInt(leadTimeDays || 15, 10)), getUserId(req), notes || null
      );
      await logCrmAudit(req, 'Costing', id, 'CREATE', `Created ${fcNo} (₹${calc.totalCostPerPiece}/pc)`);
      const [row] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_costings WHERE id = $1`, id);
      res.status(201).json(row);
    } catch (err) { next(err); }
  }

  async updateCosting(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [existing] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_costings WHERE id = $1`, id);
      if (!existing) return res.status(404).json({ message: 'Costing not found.' });

      const merged = {
        orderQty: req.body.orderQty ?? existing.order_qty,
        bomLines: req.body.bomLines ?? existing.bom_lines,
        routingLines: req.body.routingLines ?? existing.routing_lines,
        finishingCost: req.body.finishingCost ?? existing.finishing_cost,
        toolingCost: req.body.toolingCost ?? existing.tooling_cost,
        toolingMode: req.body.toolingMode ?? existing.tooling_mode,
        overheadCost: req.body.overheadCost ?? existing.overhead_cost,
        packingCost: req.body.packingCost ?? existing.packing_cost,
      };
      const calc = computeCostingTotals(merged);
      const nextStatus = req.body.approvalStatus || existing.approval_status;
      const isApproving = nextStatus === 'Approved';

      await prisma.$executeRawUnsafe(
        `UPDATE crm_costings SET
          feasible = $2, deviation_notes = $3, bom_lines = $4::jsonb, routing_lines = $5::jsonb,
          order_qty = $6, material_cost = $7, machining_cost = $8, finishing_cost = $9,
          tooling_cost = $10, tooling_mode = $11, tooling_per_piece = $12, overhead_cost = $13,
          packing_cost = $14, total_cost_per_piece = $15, capacity_check = $16, lead_time_days = $17,
          approval_status = $18, return_comment = $19,
          approved_by = CASE WHEN $20 THEN $21 ELSE approved_by END,
          approved_at = CASE WHEN $20 THEN NOW() ELSE approved_at END,
          notes = $22, is_active = $23, updated_by = $21, updated_at = NOW()
         WHERE id = $1`,
        id, req.body.feasible || existing.feasible, req.body.deviationNotes ?? existing.deviation_notes,
        JSON.stringify(calc.bomLines), JSON.stringify(calc.routingLines),
        calc.orderQty, calc.materialCost, calc.machiningCost, calc.finishingCost,
        calc.toolingCost, calc.toolingMode, calc.toolingPerPiece, calc.overheadCost,
        calc.packingCost, calc.totalCostPerPiece,
        req.body.capacityCheck || existing.capacity_check,
        Math.max(1, parseInt(req.body.leadTimeDays ?? existing.lead_time_days ?? 15, 10)),
        nextStatus, req.body.returnComment ?? existing.return_comment,
        isApproving, getUserId(req), req.body.notes ?? existing.notes,
        req.body.isActive !== undefined ? Boolean(req.body.isActive) : existing.is_active
      );
      await logCrmAudit(req, 'Costing', id, nextStatus === 'Approved' ? 'APPROVE' : 'UPDATE', `${existing.costing_no} -> ${nextStatus} (₹${calc.totalCostPerPiece}/pc)`);
      const [updated] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_costings WHERE id = $1`, id);
      res.json(updated);
    } catch (err) { next(err); }
  }

  // ─────────────────────── 7. QUOTATIONS ───────────────────────
  async listQuotations(req, res, next) {
    try {
      await ensureReady();
      const { status, search, customerId } = req.query;
      const where = ['q.is_active = true'];
      const params = [];
      if (status) { params.push(status); where.push(`q.status = $${params.length}`); }
      if (customerId) { params.push(customerId); where.push(`q.customer_id = $${params.length}`); }
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(q.quote_no ILIKE $${idx} OR COALESCE(c.name,'') ILIKE $${idx})`);
      }
      const rows = await prisma.$queryRawUnsafe(`
        SELECT q.*, c.name AS customer_name, c.gstin AS customer_gstin, c.address AS customer_address,
               e.enq_no, fc.costing_no, u.name AS owner_name
        FROM crm_quotations q
        LEFT JOIN "Customer" c ON c.id = q.customer_id
        LEFT JOIN crm_enquiries e ON e.id = q.enquiry_id
        LEFT JOIN crm_costings fc ON fc.id = q.costing_id
        LEFT JOIN "User" u ON u.id = q.owner_id
        WHERE ${where.join(' AND ')}
        ORDER BY q.created_at DESC, q.revision DESC
      `, ...params);
      res.json(rows.map((r) => ({
        ...r,
        tooling_charge: num(r.tooling_charge),
        subtotal: num(r.subtotal),
        tax_total: num(r.tax_total),
        grand_total: num(r.grand_total),
        margin_pct: num(r.margin_pct),
      })));
    } catch (err) { next(err); }
  }

  async createQuotation(req, res, next) {
    try {
      await ensureReady();
      const { customerId, contactId, opportunityId, enquiryId, costingId, lines, priceBreaks, toolingCharge, paymentTerms, deliveryTerms, leadTimeDays, validUntil, notes } = req.body;
      if (!customerId) return res.status(400).json({ message: 'Customer is required.' });
      if (costingId) {
        const [fc] = await prisma.$queryRawUnsafe(`SELECT approval_status FROM crm_costings WHERE id = $1`, costingId);
        if (!fc || fc.approval_status !== 'Approved') {
          return res.status(400).json({ message: 'Only an Approved costing can feed a quotation.' });
        }
      }
      const totals = computeQuoteTotals(lines, toolingCharge);
      if (totals.lines.length === 0) return res.status(400).json({ message: 'Add at least one quotation line item.' });
      const approver = await resolveMarginApprover(totals.marginPct);
      const id = newId();
      const quoteNo = await nextCrmNumber('QT');
      const validDate = toIsoDate(validUntil) || (() => { const d = new Date(); d.setDate(d.getDate() + 30); return toIsoDate(d); })();
      const initStatus = approver === 'None' ? 'Approved' : 'Draft';

      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_quotations (
          id, quote_no, revision, customer_id, contact_id, opportunity_id, enquiry_id, costing_id,
          lines, price_breaks, tooling_charge, subtotal, tax_total, grand_total, margin_pct,
          required_approver, payment_terms, delivery_terms, lead_time_days, valid_until, status,
          owner_id, notes, created_by, updated_by
        ) VALUES ($1,$2,1,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19::date,$20,$21,$22,$21,$21)`,
        id, quoteNo, customerId, contactId || null, opportunityId || null, enquiryId || null, costingId || null,
        JSON.stringify(totals.lines), JSON.stringify(safeJsonArray(priceBreaks)),
        totals.toolingCharge, totals.subtotal, totals.taxTotal, totals.grandTotal, totals.marginPct,
        approver, paymentTerms || '30 days', deliveryTerms || 'Ex-Works',
        Math.max(1, parseInt(leadTimeDays || 30, 10)), validDate, initStatus,
        getUserId(req), notes || null
      );

      // Update linked opportunity value & enquiry status
      if (opportunityId) {
        await prisma.$executeRawUnsafe(`UPDATE crm_opportunities SET value = $2, updated_at = NOW() WHERE id = $1`, opportunityId, totals.subtotal);
      }
      if (enquiryId) {
        await prisma.$executeRawUnsafe(`UPDATE crm_enquiries SET status = 'Quoted', updated_at = NOW() WHERE id = $1`, enquiryId);
      }

      await logCrmAudit(req, 'Quotation', id, 'CREATE', `Created ${quoteNo} rev 1 (₹${totals.grandTotal}, margin ${totals.marginPct}%, approver: ${approver})`);
      const [created] = await prisma.$queryRawUnsafe(`SELECT q.*, c.name AS customer_name FROM crm_quotations q LEFT JOIN "Customer" c ON c.id = q.customer_id WHERE q.id = $1`, id);
      res.status(201).json(created);
    } catch (err) { next(err); }
  }

  async updateQuotationAction(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const { action, decisionNote } = req.body;
      const [q] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_quotations WHERE id = $1`, id);
      if (!q) return res.status(404).json({ message: 'Quotation not found.' });

      if (action === 'submit') {
        const approver = await resolveMarginApprover(q.margin_pct);
        const st = approver === 'None' ? 'Approved' : 'Pending approval';
        await prisma.$executeRawUnsafe(`UPDATE crm_quotations SET status = $2, required_approver = $3, updated_by = $4, updated_at = NOW() WHERE id = $1`, id, st, approver, getUserId(req));
      } else if (action === 'approve') {
        await prisma.$executeRawUnsafe(`UPDATE crm_quotations SET status = 'Approved', approved_by = $2, approved_at = NOW(), updated_by = $2, updated_at = NOW() WHERE id = $1`, id, getUserId(req));
      } else if (action === 'send') {
        if (!['Approved', 'Sent'].includes(q.status) && q.required_approver !== 'None') {
          return res.status(400).json({ message: `Approval from ${q.required_approver} is required before sending.` });
        }
        await prisma.$executeRawUnsafe(`UPDATE crm_quotations SET status = 'Sent', sent_at = NOW(), updated_by = $2, updated_at = NOW() WHERE id = $1`, id, getUserId(req));
        if (q.opportunity_id) {
          const prob = await getStageProbability('Quotation sent');
          await prisma.$executeRawUnsafe(`UPDATE crm_opportunities SET stage = 'Quotation sent', probability = $2, value = $3, updated_at = NOW() WHERE id = $1 AND stage NOT IN ('Won','Lost')`, q.opportunity_id, prob, num(q.subtotal));
        }
      } else if (action === 'accept' || action === 'reject' || action === 'expire') {
        const nextSt = action === 'accept' ? 'Accepted' : action === 'reject' ? 'Rejected' : 'Expired';
        await prisma.$executeRawUnsafe(`UPDATE crm_quotations SET status = $2, decision_at = NOW(), decision_note = $3, updated_by = $4, updated_at = NOW() WHERE id = $1`, id, nextSt, decisionNote || null, getUserId(req));
        if (action === 'accept' && q.opportunity_id) {
          await prisma.$executeRawUnsafe(`UPDATE crm_opportunities SET stage = 'Won', probability = 100, closed_at = NOW(), updated_at = NOW() WHERE id = $1`, q.opportunity_id);
        }
      } else if (action === 'revise') {
        const maxRevRow = await prisma.$queryRawUnsafe(`SELECT COALESCE(MAX(revision), 1)::int AS mr FROM crm_quotations WHERE quote_no = $1`, q.quote_no);
        const nextRev = num(maxRevRow[0]?.mr, 1) + 1;
        const newLines = req.body.lines || q.lines;
        const totals = computeQuoteTotals(newLines, req.body.toolingCharge ?? q.tooling_charge);
        const approver = await resolveMarginApprover(totals.marginPct);
        const revId = newId();
        await prisma.$executeRawUnsafe(
          `INSERT INTO crm_quotations (
            id, quote_no, revision, parent_quote_id, customer_id, contact_id, opportunity_id, enquiry_id, costing_id,
            lines, price_breaks, tooling_charge, subtotal, tax_total, grand_total, margin_pct,
            required_approver, payment_terms, delivery_terms, lead_time_days, valid_until, status,
            owner_id, notes, created_by, updated_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21::date,'Draft',$22,$23,$22,$22)`,
          revId, q.quote_no, nextRev, q.id, q.customer_id, q.contact_id, q.opportunity_id, q.enquiry_id, q.costing_id,
          JSON.stringify(totals.lines), JSON.stringify(safeJsonArray(req.body.priceBreaks || q.price_breaks)),
          totals.toolingCharge, totals.subtotal, totals.taxTotal, totals.grandTotal, totals.marginPct,
          approver, req.body.paymentTerms || q.payment_terms, req.body.deliveryTerms || q.delivery_terms,
          parseInt(req.body.leadTimeDays || q.lead_time_days || 30, 10),
          toIsoDate(req.body.validUntil) || toIsoDate(q.valid_until),
          getUserId(req), req.body.notes || q.notes
        );
        await logCrmAudit(req, 'Quotation', revId, 'REVISE', `Created ${q.quote_no} rev ${nextRev}`);
        const [revRow] = await prisma.$queryRawUnsafe(`SELECT q.*, c.name AS customer_name FROM crm_quotations q LEFT JOIN "Customer" c ON c.id = q.customer_id WHERE q.id = $1`, revId);
        return res.status(201).json(revRow);
      } else if (action === 'deactivate') {
        await prisma.$executeRawUnsafe(`UPDATE crm_quotations SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`, id, getUserId(req));
      } else {
        // Edit Draft only (Sent quote cannot be edited — PDF rule!)
        if (['Sent', 'Accepted'].includes(q.status)) {
          return res.status(400).json({ message: 'A sent or accepted quotation cannot be edited. Use Revise to create a new revision.' });
        }
        const totals = computeQuoteTotals(req.body.lines || q.lines, req.body.toolingCharge ?? q.tooling_charge);
        const approver = await resolveMarginApprover(totals.marginPct);
        await prisma.$executeRawUnsafe(
          `UPDATE crm_quotations SET lines = $2::jsonb, price_breaks = $3::jsonb, tooling_charge = $4,
           subtotal = $5, tax_total = $6, grand_total = $7, margin_pct = $8, required_approver = $9,
           payment_terms = $10, delivery_terms = $11, lead_time_days = $12, valid_until = $13::date,
           drawing_flagged = false, notes = $14, updated_by = $15, updated_at = NOW() WHERE id = $1`,
          id, JSON.stringify(totals.lines), JSON.stringify(safeJsonArray(req.body.priceBreaks || q.price_breaks)),
          totals.toolingCharge, totals.subtotal, totals.taxTotal, totals.grandTotal, totals.marginPct,
          approver, req.body.paymentTerms || q.payment_terms, req.body.deliveryTerms || q.delivery_terms,
          parseInt(req.body.leadTimeDays || q.lead_time_days || 30, 10),
          toIsoDate(req.body.validUntil) || toIsoDate(q.valid_until),
          req.body.notes ?? q.notes, getUserId(req)
        );
      }

      await logCrmAudit(req, 'Quotation', id, String(action || 'UPDATE').toUpperCase(), `Action ${action || 'update'} on ${q.quote_no} rev ${q.revision}`);
      const [updated] = await prisma.$queryRawUnsafe(`SELECT q.*, c.name AS customer_name FROM crm_quotations q LEFT JOIN "Customer" c ON c.id = q.customer_id WHERE q.id = $1`, id);
      res.json(updated);
    } catch (err) { next(err); }
  }

  // ─────────────────────── 8. SAMPLES / PROTOTYPES ───────────────────────
  async listSamples(req, res, next) {
    try {
      await ensureReady();
      const { result, search } = req.query;
      const where = ['s.is_active = true'];
      const params = [];
      if (result) { params.push(result); where.push(`s.result = $${params.length}`); }
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(s.sample_no ILIKE $${idx} OR s.part_name ILIKE $${idx} OR COALESCE(c.name,'') ILIKE $${idx})`);
      }
      const rows = await prisma.$queryRawUnsafe(`
        SELECT s.*, c.name AS customer_name, e.enq_no, u.name AS owner_name
        FROM crm_samples s
        LEFT JOIN "Customer" c ON c.id = s.customer_id
        LEFT JOIN crm_enquiries e ON e.id = s.enquiry_id
        LEFT JOIN "User" u ON u.id = s.owner_id
        WHERE ${where.join(' AND ')}
        ORDER BY s.created_at DESC
      `, ...params);
      res.json(rows.map((r) => ({ ...r, qty: num(r.qty) })));
    } catch (err) { next(err); }
  }

  async createSample(req, res, next) {
    try {
      await ensureReady();
      const { enquiryId, customerId, productId, partName, qty, chargeType, dueDate, parentSampleId, notes } = req.body;
      if (!customerId || !String(partName || '').trim()) {
        return res.status(400).json({ message: 'Customer and part name are required.' });
      }
      const id = newId();
      const sampleNo = await nextCrmNumber('SMP');
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_samples (id, sample_no, enquiry_id, customer_id, product_id, part_name, qty, charge_type, due_date, status, result, parent_sample_id, owner_id, notes, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::date,'Requested','Awaited',$10,$11,$12,$11,$11)`,
        id, sampleNo, enquiryId || null, customerId, productId || null, String(partName).trim(),
        Math.max(1, num(qty, 1)), chargeType || 'Free', toIsoDate(dueDate) || null,
        parentSampleId || null, getUserId(req), notes || null
      );
      await logCrmAudit(req, 'Sample', id, 'CREATE', `Created ${sampleNo} (${partName})`);
      const [created] = await prisma.$queryRawUnsafe(`SELECT s.*, c.name AS customer_name FROM crm_samples s LEFT JOIN "Customer" c ON c.id = s.customer_id WHERE s.id = $1`, id);
      res.status(201).json(created);
    } catch (err) { next(err); }
  }

  async updateSample(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [s] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_samples WHERE id = $1`, id);
      if (!s) return res.status(404).json({ message: 'Sample not found.' });

      const { action, courier, trackingNo, inspectionReportUrl, result, customerRemarks, isActive } = req.body;
      let status = req.body.status || s.status;
      let dispatchedAt = s.dispatched_at;
      let resultDate = toIsoDate(s.result_date);
      let nextResult = result || s.result;

      if (action === 'start') status = 'In progress';
      if (action === 'dispatch') {
        status = 'Dispatched';
        dispatchedAt = new Date();
      }
      if (action === 'record_result') {
        if (nextResult !== 'Approved' && !String(customerRemarks || '').trim()) {
          return res.status(400).json({ message: 'Customer remarks are required when sample is not approved.' });
        }
        status = nextResult;
        resultDate = toIsoDate(new Date());
      }

      await prisma.$executeRawUnsafe(
        `UPDATE crm_samples SET status = $2, dispatched_at = $3, courier = $4, tracking_no = $5,
         inspection_report_url = $6, result = $7, customer_remarks = $8, result_date = $9::date,
         is_active = $10, updated_by = $11, updated_at = NOW() WHERE id = $1`,
        id, status, dispatchedAt, courier ?? s.courier, trackingNo ?? s.tracking_no,
        inspectionReportUrl ?? s.inspection_report_url, nextResult,
        customerRemarks ?? s.customer_remarks, resultDate,
        isActive !== undefined ? Boolean(isActive) : s.is_active, getUserId(req)
      );
      await logCrmAudit(req, 'Sample', id, String(action || 'UPDATE').toUpperCase(), `${s.sample_no} -> ${status} (${nextResult})`);
      const [updated] = await prisma.$queryRawUnsafe(`SELECT s.*, c.name AS customer_name FROM crm_samples s LEFT JOIN "Customer" c ON c.id = s.customer_id WHERE s.id = $1`, id);
      res.json(updated);
    } catch (err) { next(err); }
  }
}

module.exports = new CrmWorkflowController();
