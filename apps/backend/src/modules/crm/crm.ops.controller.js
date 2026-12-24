const prisma = require('../../database/prisma');
const { ensureCrmSchema } = require('../../database/migrations/ensure_crm_schema');
const {
  newId,
  num,
  round2,
  toIsoDate,
  getUserId,
  getUserName,
  isAdminRole,
  formatCrmNumber,
  nextCrmNumber,
  getAllSettingsMap,
  logCrmAudit,
  safeJsonArray,
  fetchLiveCustomerMap,
  stateNameFromGstin,
  resolveCrmModuleFolder,
  promoteCrmUploadToRecordFolder,
} = require('./crm.helpers');

let ready = false;
async function ensureReady() {
  if (!ready) {
    await ensureCrmSchema(prisma, false);
    ready = true;
  }
}

class CrmOpsController {
  // ─────────────────────── 9. SALES ORDERS (CRM + LIVE ERP) ───────────────────────
  async listOrders(req, res, next) {
    try {
      await ensureReady();
      const [crmOrders, erpOrders] = await Promise.all([
        prisma.$queryRawUnsafe(`
          SELECT so.*, c.name AS customer_name, q.quote_no, q.revision AS quote_revision, u.name AS owner_name
          FROM crm_sales_orders so
          LEFT JOIN "Customer" c ON c.id = so.customer_id
          LEFT JOIN crm_quotations q ON q.id = so.quotation_id
          LEFT JOIN "User" u ON u.id = so.owner_id
          WHERE so.is_active = true
          ORDER BY so.created_at DESC
        `),
        prisma.$queryRawUnsafe(`
          SELECT o.id, o.reference_no, o.doc_no, o.customer_id, c.name AS customer_name,
                 o.type, o.status, o.delivery_date, o.created_at, o.customer_ref_no,
                 o.grand_total::float AS grand_total, o.total_subtotal::float AS subtotal,
                 (o.cgst + o.sgst + o.igst)::float AS tax_total,
                 o.sales_employee, o.payment_status,
                 COALESCE((SELECT SUM(i.quantity)::float FROM customer_order_items i WHERE i.order_id = o.id), 0) AS ordered_qty,
                 COALESCE((SELECT SUM(d.quantity)::float FROM customer_order_deliveries d WHERE d.order_id = o.id AND d.status = 'Delivered'), 0) AS dispatched_qty
          FROM customer_orders o
          LEFT JOIN "Customer" c ON c.id = o.customer_id
          WHERE o.deleted_at IS NULL AND o.type = 'Sales Order'
          ORDER BY o.created_at DESC
        `),
      ]);
      res.json({
        crmOrders: crmOrders.map((r) => ({ ...r, subtotal: num(r.subtotal), tax_total: num(r.tax_total), grand_total: num(r.grand_total) })),
        erpOrders: erpOrders.map((r) => ({
          ...r,
          pending_qty: Math.max(0, round2(num(r.ordered_qty) - num(r.dispatched_qty))),
        })),
      });
    } catch (err) { next(err); }
  }

  async createOrder(req, res, next) {
    try {
      await ensureReady();
      const { customerId, customerPoNo, customerPoDate, customerPoFile, quotationId, enquiryId, shipToAddress, lines, deliverySchedule, notes } = req.body;
      if (!customerId) return res.status(400).json({ message: 'Customer is required.' });

      // Duplicate PO check per customer (PDF rule)
      if (customerPoNo && String(customerPoNo).trim()) {
        const dup = await prisma.$queryRawUnsafe(
          `SELECT so_no FROM crm_sales_orders WHERE is_active = true AND customer_id = $1 AND LOWER(TRIM(customer_po_no)) = LOWER(TRIM($2)) LIMIT 1`,
          customerId, String(customerPoNo).trim()
        );
        if (dup[0]) return res.status(400).json({ message: `Duplicate customer PO number (already on ${dup[0].so_no}).` });
      }

      let sourceLines = safeJsonArray(lines);
      let finalEnqId = enquiryId || null;
      if (quotationId && sourceLines.length === 0) {
        const [q] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_quotations WHERE id = $1`, quotationId);
        if (q) {
          sourceLines = safeJsonArray(q.lines);
          finalEnqId = finalEnqId || q.enquiry_id;
        }
      }
      if (sourceLines.length === 0) return res.status(400).json({ message: 'Add at least one order line.' });

      let subtotal = 0;
      let taxTotal = 0;
      const cleanLines = sourceLines.map((l) => {
        const qty = num(l.qty, 0);
        const rate = num(l.rate, 0);
        const gst = num(l.gstRate, 18);
        const taxable = round2(qty * rate);
        const tax = round2((taxable * gst) / 100);
        subtotal += taxable;
        taxTotal += tax;
        return { ...l, qty, rate, gstRate: gst, producedQty: num(l.producedQty, 0), dispatchedQty: num(l.dispatchedQty, 0) };
      });
      subtotal = round2(subtotal);
      taxTotal = round2(taxTotal);
      const grandTotal = round2(subtotal + taxTotal);

      const id = newId();
      const soNo = await nextCrmNumber('SO');
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_sales_orders (
          id, so_no, customer_id, customer_po_no, customer_po_date, customer_po_file,
          quotation_id, enquiry_id, ship_to_address, lines, delivery_schedule,
          subtotal, tax_total, grand_total, status, owner_id, notes, created_by, updated_by
        ) VALUES ($1,$2,$3,$4,$5::date,$6,$7,$8,$9,$10::jsonb,$11::jsonb,$12,$13,$14,'Draft',$15,$16,$15,$15)`,
        id, soNo, customerId, customerPoNo ? String(customerPoNo).trim() : null,
        toIsoDate(customerPoDate), customerPoFile || null, quotationId || null, finalEnqId,
        shipToAddress || null, JSON.stringify(cleanLines), JSON.stringify(safeJsonArray(deliverySchedule)),
        subtotal, taxTotal, grandTotal, getUserId(req), notes || null
      );
      await logCrmAudit(req, 'SalesOrder', id, 'CREATE', `Created ${soNo} (₹${grandTotal})`);
      const [created] = await prisma.$queryRawUnsafe(`SELECT so.*, c.name AS customer_name FROM crm_sales_orders so LEFT JOIN "Customer" c ON c.id = so.customer_id WHERE so.id = $1`, id);
      res.status(201).json(created);
    } catch (err) { next(err); }
  }

  async updateOrderAction(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const { action, amendNote, sampleOverrideNote, isActive } = req.body;
      const [so] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_sales_orders WHERE id = $1`, id);
      if (!so) return res.status(404).json({ message: 'Sales order not found.' });

      if (action === 'confirm') {
        const custMap = await fetchLiveCustomerMap();
        const cust = custMap.get(so.customer_id);
        if (cust?.effective_status === 'On hold') {
          return res.status(400).json({ message: `Customer "${cust.name}" is On hold. Clear hold before confirming orders.` });
        }
        const creditLimit = num(cust?.credit_limit, 0);
        const available = num(cust?.available_credit, 0);
        const snapshot = { creditLimit, outstanding: num(cust?.outstanding, 0), availableCredit: available, orderTotal: num(so.grand_total) };
        const creditOk = creditLimit <= 0 || num(so.grand_total) <= available;
        if (!creditOk && !req.body.overrideCredit) {
          return res.status(400).json({ message: `Order exceeds available credit (₹${available.toLocaleString('en-IN')} available of ₹${creditLimit.toLocaleString('en-IN')} limit).`, creditSnapshot: snapshot });
        }
        await prisma.$executeRawUnsafe(`UPDATE crm_sales_orders SET status = 'Confirmed', credit_checked_ok = true, credit_snapshot = $2::jsonb, updated_by = $3, updated_at = NOW() WHERE id = $1`, id, JSON.stringify(snapshot), getUserId(req));
      } else if (action === 'release') {
        // PDF rule: Mass production cannot be released until linked sample is approved (unless override note)
        if (so.enquiry_id) {
          const samples = await prisma.$queryRawUnsafe(`SELECT sample_no, result FROM crm_samples WHERE enquiry_id = $1 AND is_active = true`, so.enquiry_id);
          if (samples.length > 0 && !samples.some((s) => s.result === 'Approved') && !String(sampleOverrideNote || '').trim()) {
            return res.status(400).json({ message: 'Linked sample is not approved yet. Approve sample or provide an override reason.' });
          }
        }
        await prisma.$executeRawUnsafe(`UPDATE crm_sales_orders SET status = 'Released', sample_override_note = $2, updated_by = $3, updated_at = NOW() WHERE id = $1`, id, sampleOverrideNote || null, getUserId(req));
      } else if (action === 'part_dispatch') {
        await prisma.$executeRawUnsafe(`UPDATE crm_sales_orders SET status = 'Part dispatched', updated_by = $2, updated_at = NOW() WHERE id = $1`, id, getUserId(req));
      } else if (action === 'complete') {
        await prisma.$executeRawUnsafe(`UPDATE crm_sales_orders SET status = 'Completed', updated_by = $2, updated_at = NOW() WHERE id = $1`, id, getUserId(req));
      } else if (action === 'cancel' || action === 'short_close') {
        await prisma.$executeRawUnsafe(`UPDATE crm_sales_orders SET status = $2, amend_note = $3, updated_by = $4, updated_at = NOW() WHERE id = $1`, id, action === 'cancel' ? 'Cancelled' : 'Completed', amendNote || null, getUserId(req));
      } else if (action === 'amend') {
        await prisma.$executeRawUnsafe(`UPDATE crm_sales_orders SET amend_note = $2, updated_by = $3, updated_at = NOW() WHERE id = $1`, id, amendNote || 'Amended', getUserId(req));
      } else if (isActive === false) {
        await prisma.$executeRawUnsafe(`UPDATE crm_sales_orders SET is_active = false, updated_by = $2, updated_at = NOW() WHERE id = $1`, id, getUserId(req));
      }

      await logCrmAudit(req, 'SalesOrder', id, String(action || 'UPDATE').toUpperCase(), `${so.so_no} action: ${action || 'update'}`);
      const [updated] = await prisma.$queryRawUnsafe(`SELECT so.*, c.name AS customer_name FROM crm_sales_orders so LEFT JOIN "Customer" c ON c.id = so.customer_id WHERE so.id = $1`, id);
      res.json(updated);
    } catch (err) { next(err); }
  }

  // ─────────────────────── 10. ORDER TRACKING (LIVE READ-ONLY) ───────────────────────
  async getOrderTracking(req, res, next) {
    try {
      await ensureReady();
      const [orders, batches, deliveries, invoices] = await Promise.all([
        prisma.$queryRawUnsafe(`
          SELECT o.id, o.reference_no, o.doc_no, o.customer_id, c.name AS customer_name, c.email AS customer_email,
                 o.type, o.status, o.delivery_date, o.created_at, o.grand_total::float AS grand_total,
                 o.payment_status, o.vehicle_no, o.eway_bill_no, o.transporter_name,
                 COALESCE((SELECT SUM(i.quantity)::float FROM customer_order_items i WHERE i.order_id = o.id), 0) AS ordered_qty,
                 (SELECT string_agg(COALESCE(i.product_name, p.name, 'Item'), ', ') FROM customer_order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = o.id) AS items_summary
          FROM customer_orders o
          LEFT JOIN "Customer" c ON c.id = o.customer_id
          WHERE o.deleted_at IS NULL AND o.type IN ('Sales Order', 'Invoice', 'Tax Invoice')
          ORDER BY o.delivery_date ASC NULLS LAST, o.created_at DESC
        `),
        prisma.$queryRawUnsafe(`
          SELECT b.id, b.reference_no, b.order_id, b.status, b.qc_status, b.batch_no,
                 b.quantity::float AS quantity, COALESCE(b.good_quantity, 0)::float AS good_quantity,
                 COALESCE(b.rejected_quantity, 0)::float AS rejected_quantity,
                 b.complete_date, p.name AS product_name
          FROM production_batches b
          LEFT JOIN products p ON p.id = b.product_id
          WHERE b.deleted_at IS NULL
          ORDER BY b.created_at DESC
        `).catch(() => []),
        prisma.$queryRawUnsafe(`SELECT order_id, delivery_date, quantity::float AS quantity, status, note FROM customer_order_deliveries`).catch(() => []),
        prisma.$queryRawUnsafe(`
          SELECT source_order_id, reference_no, doc_no, payment_status, grand_total::float AS grand_total
          FROM customer_orders WHERE deleted_at IS NULL AND type IN ('Invoice','Tax Invoice','POS') AND source_order_id IS NOT NULL
        `).catch(() => []),
      ]);

      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const rows = orders.map((o) => {
        const linkedBatches = batches.filter((b) => b.order_id === o.id);
        const linkedDeliveries = deliveries.filter((d) => d.order_id === o.id);
        const linkedInvoice = invoices.find((inv) => inv.source_order_id === o.id) || (['Invoice', 'Tax Invoice'].includes(o.type) ? o : null);
        const dispatchedQty = round2(linkedDeliveries.filter((d) => d.status === 'Delivered').reduce((s, d) => s + num(d.quantity), 0));
        const producedQty = round2(linkedBatches.reduce((s, b) => s + num(b.good_quantity), 0));
        const rejectedQty = round2(linkedBatches.reduce((s, b) => s + num(b.rejected_quantity), 0));
        const promised = o.delivery_date ? new Date(o.delivery_date) : null;
        const isDelivered = o.status === 'Delivered' || (num(o.ordered_qty) > 0 && dispatchedQty >= num(o.ordered_qty));

        let health = 'On track';
        if (isDelivered) {
          health = 'Delivered';
        } else if (promised) {
          const diffDays = Math.round((promised.getTime() - today.getTime()) / 86400000);
          if (diffDays < 0) health = 'Late';
          else if (diffDays <= 3) health = 'At risk';
        }

        const primaryBatch = linkedBatches[0] || null;
        return {
          orderId: o.id,
          referenceNo: o.doc_no || o.reference_no,
          type: o.type,
          customerName: o.customer_name,
          customerEmail: o.customer_email,
          itemsSummary: o.items_summary || '-',
          orderStatus: o.status,
          orderedQty: round2(num(o.ordered_qty)),
          producedQty,
          rejectedQty,
          dispatchedQty,
          pendingQty: Math.max(0, round2(num(o.ordered_qty) - dispatchedQty)),
          workOrderNo: primaryBatch?.reference_no || '-',
          workOrderStage: primaryBatch?.status || 'Awaiting release',
          qcStatus: primaryBatch?.qc_status || (rejectedQty > 0 ? 'Partial Reject' : 'Pending'),
          vehicleNo: o.vehicle_no || '-',
          ewayBillNo: o.eway_bill_no || '-',
          invoiceNo: linkedInvoice?.doc_no || linkedInvoice?.reference_no || '-',
          paymentStatus: linkedInvoice?.payment_status || o.payment_status || 'UNPAID',
          promisedDate: toIsoDate(o.delivery_date),
          expectedDate: toIsoDate(primaryBatch?.complete_date || o.delivery_date),
          grandTotal: round2(num(o.grand_total)),
          health,
        };
      });

      res.json(rows);
    } catch (err) { next(err); }
  }

  // ─────────────────────── 11. ACTIVITIES ───────────────────────
  async listActivities(req, res, next) {
    try {
      await ensureReady();
      const { status, activityType, assignedTo, relatedType, relatedId, search } = req.query;
      const where = ['a.is_active = true'];
      const params = [];
      if (status) { params.push(status); where.push(`a.status = $${params.length}`); }
      if (activityType) { params.push(activityType); where.push(`a.activity_type = $${params.length}`); }
      if (assignedTo) { params.push(assignedTo); where.push(`a.assigned_to = $${params.length}`); }
      if (relatedType) { params.push(relatedType); where.push(`a.related_type = $${params.length}`); }
      if (relatedId) { params.push(relatedId); where.push(`a.related_id = $${params.length}`); }
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(a.act_no ILIKE $${idx} OR a.subject ILIKE $${idx} OR COALESCE(a.related_label,'') ILIKE $${idx})`);
      }
      const rows = await prisma.$queryRawUnsafe(`
        SELECT a.*, u.name AS assigned_name
        FROM crm_activities a
        LEFT JOIN "User" u ON u.id = a.assigned_to
        WHERE ${where.join(' AND ')}
        ORDER BY a.due_at ASC
      `, ...params);
      res.json(rows);
    } catch (err) { next(err); }
  }

  async createActivity(req, res, next) {
    try {
      await ensureReady();
      const { activityType, relatedType, relatedId, relatedLabel, subject, dueAt, assignedTo, priority, outcomeNotes } = req.body;
      if (!String(subject || '').trim() || !dueAt) {
        return res.status(400).json({ message: 'Subject and due date/time are required.' });
      }
      const id = newId();
      const actNo = await nextCrmNumber('ACT');
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_activities (id, act_no, activity_type, related_type, related_id, related_label, subject, due_at, assigned_to, priority, outcome_notes, status, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9,$10,$11,'Open',$12,$12)`,
        id, actNo, activityType || 'Call', relatedType || 'Customer', relatedId || 'general',
        relatedLabel || null, String(subject).trim(), new Date(dueAt).toISOString(),
        assignedTo || getUserId(req), priority || 'Normal', outcomeNotes || null, getUserId(req)
      );
      await logCrmAudit(req, 'Activity', id, 'CREATE', `Logged ${actNo}: ${subject}`);
      const [created] = await prisma.$queryRawUnsafe(`SELECT a.*, u.name AS assigned_name FROM crm_activities a LEFT JOIN "User" u ON u.id = a.assigned_to WHERE a.id = $1`, id);
      res.status(201).json(created);
    } catch (err) { next(err); }
  }

  async updateActivity(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [a] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_activities WHERE id = $1`, id);
      if (!a) return res.status(404).json({ message: 'Activity not found.' });

      const nextStatus = req.body.status || a.status;
      const notes = req.body.outcomeNotes !== undefined ? req.body.outcomeNotes : a.outcome_notes;
      if (nextStatus === 'Done' && !String(notes || '').trim()) {
        return res.status(400).json({ message: 'Outcome notes are required to mark an activity Done.' });
      }

      await prisma.$executeRawUnsafe(
        `UPDATE crm_activities SET status = $2, outcome_notes = $3, priority = $4, assigned_to = $5,
         due_at = $6::timestamptz, completed_at = CASE WHEN $7 THEN COALESCE(completed_at, NOW()) ELSE completed_at END,
         is_active = $8, updated_by = $9, updated_at = NOW() WHERE id = $1`,
        id, nextStatus, notes || null, req.body.priority || a.priority,
        req.body.assignedTo || a.assigned_to,
        req.body.dueAt ? new Date(req.body.dueAt).toISOString() : new Date(a.due_at).toISOString(),
        nextStatus === 'Done',
        req.body.isActive !== undefined ? Boolean(req.body.isActive) : a.is_active,
        getUserId(req)
      );

      let nextAct = null;
      if (req.body.createNext && req.body.nextDueAt && req.body.nextSubject) {
        const nextId = newId();
        const actNo = await nextCrmNumber('ACT');
        await prisma.$executeRawUnsafe(
          `INSERT INTO crm_activities (id, act_no, activity_type, related_type, related_id, related_label, subject, due_at, assigned_to, priority, status, created_by, updated_by)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::timestamptz,$9,$10,'Open',$11,$11)`,
          nextId, actNo, req.body.nextType || a.activity_type, a.related_type, a.related_id,
          a.related_label, req.body.nextSubject, new Date(req.body.nextDueAt).toISOString(),
          req.body.assignedTo || a.assigned_to, req.body.nextPriority || 'Normal', getUserId(req)
        );
        [nextAct] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_activities WHERE id = $1`, nextId);
      }

      const [updated] = await prisma.$queryRawUnsafe(`SELECT a.*, u.name AS assigned_name FROM crm_activities a LEFT JOIN "User" u ON u.id = a.assigned_to WHERE a.id = $1`, id);
      res.json({ activity: updated, nextActivity: nextAct });
    } catch (err) { next(err); }
  }

  // ─────────────────────── 12. COMPLAINTS & RETURNS ───────────────────────
  async listComplaints(req, res, next) {
    try {
      await ensureReady();
      const { status, severity, search } = req.query;
      const where = ['cp.is_active = true'];
      const params = [];
      if (status) { params.push(status); where.push(`cp.status = $${params.length}`); }
      if (severity) { params.push(severity); where.push(`cp.severity = $${params.length}`); }
      if (search && String(search).trim()) {
        params.push(`%${String(search).trim()}%`);
        const idx = params.length;
        where.push(`(cp.cmp_no ILIKE $${idx} OR COALESCE(c.name,'') ILIKE $${idx} OR COALESCE(cp.batch_no,'') ILIKE $${idx} OR COALESCE(cp.order_ref,'') ILIKE $${idx})`);
      }
      const [rows, liveReturns] = await Promise.all([
        prisma.$queryRawUnsafe(`
          SELECT cp.*, c.name AS customer_name, u.name AS assigned_name
          FROM crm_complaints cp
          LEFT JOIN "Customer" c ON c.id = cp.customer_id
          LEFT JOIN "User" u ON u.id = cp.assigned_to
          WHERE ${where.join(' AND ')}
          ORDER BY cp.created_at DESC
        `, ...params),
        prisma.$queryRawUnsafe(`
          SELECT r.id, r.return_no, r.reason, r.refund_method, r.refund_amount::float AS refund_amount,
                 r.status, r.created_at, o.reference_no AS invoice_no, c.name AS customer_name
          FROM sales_returns r
          LEFT JOIN customer_orders o ON o.id = r.invoice_id
          LEFT JOIN "Customer" c ON c.id = o.customer_id
          ORDER BY r.created_at DESC LIMIT 50
        `).catch(() => []),
      ]);
      res.json({ complaints: rows.map((r) => ({ ...r, defect_qty: num(r.defect_qty) })), liveReturns });
    } catch (err) { next(err); }
  }

  async createComplaint(req, res, next) {
    try {
      await ensureReady();
      const { customerId, orderRef, invoiceRef, productId, productName, batchNo, defectType, defectQty, severity, containmentNote, assignedTo, notes, photos } = req.body;
      if (!customerId) return res.status(400).json({ message: 'Customer is required.' });
      const id = newId();
      const cmpNo = await nextCrmNumber('CMP');
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_complaints (id, cmp_no, customer_id, order_ref, invoice_ref, product_id, product_name, batch_no, defect_type, defect_qty, severity, containment_note, status, photos, assigned_to, notes, created_by, updated_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'Open',$13::jsonb,$14,$15,$16,$16)`,
        id, cmpNo, customerId, orderRef || null, invoiceRef || null, productId || null,
        productName || null, batchNo || null, defectType || 'Dimension', Math.max(1, num(defectQty, 1)),
        severity || 'Major', containmentNote || null, JSON.stringify(safeJsonArray(photos)),
        assignedTo || getUserId(req), notes || null, getUserId(req)
      );
      await logCrmAudit(req, 'Complaint', id, 'CREATE', `Registered ${cmpNo} (${defectType || 'Dimension'}, ${severity || 'Major'})`);
      const [created] = await prisma.$queryRawUnsafe(`SELECT cp.*, c.name AS customer_name FROM crm_complaints cp LEFT JOIN "Customer" c ON c.id = cp.customer_id WHERE cp.id = $1`, id);
      res.status(201).json(created);
    } catch (err) { next(err); }
  }

  async updateComplaint(req, res, next) {
    try {
      await ensureReady();
      const { id } = req.params;
      const [cp] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_complaints WHERE id = $1`, id);
      if (!cp) return res.status(404).json({ message: 'Complaint not found.' });

      const nextStatus = req.body.status || cp.status;
      const rootCause = req.body.rootCause !== undefined ? req.body.rootCause : cp.root_cause;
      const capa = req.body.capa !== undefined ? req.body.capa : cp.capa;
      const resolution = req.body.resolution !== undefined ? req.body.resolution : cp.resolution;

      // PDF rule: closed only after root cause, CAPA & resolution!
      if (nextStatus === 'Closed' && (!String(rootCause || '').trim() || !String(capa || '').trim() || !String(resolution || '').trim())) {
        return res.status(400).json({ message: 'Root cause, Corrective/Preventive action (CAPA), and Resolution are required before closing a complaint.' });
      }

      await prisma.$executeRawUnsafe(
        `UPDATE crm_complaints SET status = $2, root_cause = $3, capa = $4, resolution = $5,
         containment_note = $6, assigned_to = $7, linked_return_no = $8,
         closed_at = CASE WHEN $9 THEN COALESCE(closed_at, NOW()) ELSE NULL END,
         is_active = $10, updated_by = $11, updated_at = NOW() WHERE id = $1`,
        id, nextStatus, rootCause || null, capa || null, resolution || null,
        req.body.containmentNote ?? cp.containment_note, req.body.assignedTo ?? cp.assigned_to,
        req.body.linkedReturnNo ?? cp.linked_return_no, nextStatus === 'Closed',
        req.body.isActive !== undefined ? Boolean(req.body.isActive) : cp.is_active, getUserId(req)
      );
      await logCrmAudit(req, 'Complaint', id, 'UPDATE', `${cp.cmp_no} -> ${nextStatus}`);
      const [updated] = await prisma.$queryRawUnsafe(`SELECT cp.*, c.name AS customer_name FROM crm_complaints cp LEFT JOIN "Customer" c ON c.id = cp.customer_id WHERE cp.id = $1`, id);
      res.json(updated);
    } catch (err) { next(err); }
  }

  // ─────────────────────── 13. REPORTS (ALL 7 PDF REPORTS) ───────────────────────
  async getReports(req, res, next) {
    try {
      await ensureReady();
      const { from, to, ownerId, region, customerId, product } = req.query;
      const start = toIsoDate(from);
      const end = toIsoDate(to);
      const today = new Date();

      const [leads, enqs, opps, quotes, crmOrders, erpOrders, activities, complaints, users, settings] = await Promise.all([
        prisma.$queryRawUnsafe(`SELECT * FROM crm_leads WHERE is_active = true`),
        prisma.$queryRawUnsafe(`SELECT * FROM crm_enquiries WHERE is_active = true`),
        prisma.$queryRawUnsafe(`SELECT o.*, u.name AS owner_name, c.name AS customer_name, c.gstin FROM crm_opportunities o LEFT JOIN "User" u ON u.id = o.owner_id LEFT JOIN "Customer" c ON c.id = o.customer_id WHERE o.is_active = true`),
        prisma.$queryRawUnsafe(`SELECT q.*, c.name AS customer_name, u.name AS owner_name FROM crm_quotations q LEFT JOIN "Customer" c ON c.id = q.customer_id LEFT JOIN "User" u ON u.id = q.owner_id WHERE q.is_active = true`),
        prisma.$queryRawUnsafe(`SELECT so.*, c.name AS customer_name FROM crm_sales_orders so LEFT JOIN "Customer" c ON c.id = so.customer_id WHERE so.is_active = true`),
        prisma.$queryRawUnsafe(`
          SELECT o.id, o.reference_no, o.doc_no, o.customer_id, c.name AS customer_name, c.gstin,
                 o.place_of_supply, o.buyer_state_code, o.sales_employee, o.type, o.status,
                 o.delivery_date, o.created_at, o.grand_total::float AS grand_total, o.total_subtotal::float AS subtotal,
                 COALESCE((SELECT SUM(i.quantity)::float FROM customer_order_items i WHERE i.order_id = o.id), 0) AS ordered_qty,
                 COALESCE((SELECT SUM(d.quantity)::float FROM customer_order_deliveries d WHERE d.order_id = o.id AND d.status = 'Delivered'), 0) AS dispatched_qty,
                 (SELECT string_agg(COALESCE(i.product_name, p.name, 'Item'), ', ') FROM customer_order_items i LEFT JOIN products p ON p.id = i.product_id WHERE i.order_id = o.id) AS product_names
          FROM customer_orders o
          LEFT JOIN "Customer" c ON c.id = o.customer_id
          WHERE o.deleted_at IS NULL
        `),
        prisma.$queryRawUnsafe(`SELECT a.*, u.name AS assigned_name FROM crm_activities a LEFT JOIN "User" u ON u.id = a.assigned_to WHERE a.is_active = true`),
        prisma.$queryRawUnsafe(`SELECT cp.*, c.name AS customer_name FROM crm_complaints cp LEFT JOIN "Customer" c ON c.id = cp.customer_id WHERE cp.is_active = true`),
        prisma.$queryRawUnsafe(`SELECT id, name, role::text AS role FROM "User" WHERE "isActive" = true ORDER BY name ASC`),
        getAllSettingsMap(),
      ]);

      const inDate = (val) => {
        const d = toIsoDate(val);
        if (!d) return !start && !end;
        if (start && d < start) return false;
        if (end && d > end) return false;
        return true;
      };
      const matchCustomer = (cid) => !customerId || cid === customerId;
      const matchOwner = (oid) => !ownerId || oid === ownerId;
      const matchRegion = (st) => !region || String(st || '').toLowerCase() === String(region).toLowerCase();
      const matchProd = (txt) => !product || String(txt || '').toLowerCase().includes(String(product).toLowerCase());

      const fLeads = leads.filter((l) => inDate(l.created_at) && matchOwner(l.owner_id) && matchRegion(l.state) && matchProd(l.product_interest));
      const fEnqs = enqs.filter((e) => inDate(e.enq_date || e.created_at) && matchCustomer(e.customer_id) && matchOwner(e.owner_id) && matchProd(JSON.stringify(e.items)));
      const fQuotes = quotes.filter((q) => inDate(q.quote_date || q.created_at) && matchCustomer(q.customer_id) && matchOwner(q.owner_id) && matchProd(JSON.stringify(q.lines)));
      const fOpps = opps.filter((o) => inDate(o.created_at) && matchCustomer(o.customer_id) && matchOwner(o.owner_id) && matchRegion(o.region || stateNameFromGstin(o.gstin)) && matchProd(o.product_group || o.title));
      const wonOpps = fOpps.filter((o) => o.stage === 'Won');
      const lostOpps = fOpps.filter((o) => o.stage === 'Lost');

      // 1. Sales Funnel
      const funnel = [
        { stage: 'Leads', count: fLeads.length, value: 0, conversionPct: null },
        { stage: 'Enquiries', count: fEnqs.length, value: 0, conversionPct: fLeads.length > 0 ? round2((fEnqs.length / fLeads.length) * 100) : null },
        { stage: 'Quotations', count: fQuotes.length, value: round2(fQuotes.reduce((s, q) => s + num(q.grand_total), 0)), conversionPct: fEnqs.length > 0 ? round2((fQuotes.length / fEnqs.length) * 100) : null },
        { stage: 'Orders won', count: wonOpps.length, value: round2(wonOpps.reduce((s, o) => s + num(o.value), 0)), conversionPct: fQuotes.length > 0 ? round2((wonOpps.length / fQuotes.length) * 100) : null },
      ];

      // 2. Quotation Register
      const quotationRegister = fQuotes.map((q) => {
        const qDate = new Date(q.quote_date || q.created_at);
        const ageDays = Math.max(0, Math.floor((today.getTime() - qDate.getTime()) / 86400000));
        return {
          quoteNo: `${q.quote_no} rev ${q.revision}`,
          quoteDate: toIsoDate(q.quote_date || q.created_at),
          customer: q.customer_name || '-',
          owner: q.owner_name || '-',
          value: round2(num(q.grand_total)),
          marginPct: num(q.margin_pct),
          status: q.status,
          ageDays,
        };
      });

      // 3. Win & Loss
      const lostByReasonMap = {};
      for (const o of lostOpps) {
        const reason = o.lost_reason || 'Unspecified';
        lostByReasonMap[reason] = (lostByReasonMap[reason] || 0) + 1;
      }
      const winLoss = {
        won: wonOpps.length,
        wonValue: round2(wonOpps.reduce((s, o) => s + num(o.value), 0)),
        lost: lostOpps.length,
        lostValue: round2(lostOpps.reduce((s, o) => s + num(o.value), 0)),
        winRate: wonOpps.length + lostOpps.length > 0 ? round2((wonOpps.length / (wonOpps.length + lostOpps.length)) * 100) : null,
        lostReasons: Object.entries(lostByReasonMap).map(([reason, count]) => ({ reason, count })),
      };

      // 4. Order Book (Live ERP Sales Orders + CRM Sales Orders)
      const fErpOrders = erpOrders.filter((o) => o.type === 'Sales Order' && inDate(o.created_at) && matchCustomer(o.customer_id) && matchRegion(stateNameFromGstin(o.gstin, o.buyer_state_code || o.place_of_supply)) && matchProd(o.product_names));
      const orderBook = [
        ...fErpOrders.map((o) => ({
          source: 'ERP Live',
          orderNo: o.doc_no || o.reference_no,
          customer: o.customer_name || '-',
          orderedQty: round2(num(o.ordered_qty)),
          dispatchedQty: round2(num(o.dispatched_qty)),
          pendingQty: Math.max(0, round2(num(o.ordered_qty) - num(o.dispatched_qty))),
          value: round2(num(o.grand_total)),
          dueDate: toIsoDate(o.delivery_date),
          status: o.status,
        })),
        ...crmOrders.filter((so) => inDate(so.so_date || so.created_at) && matchCustomer(so.customer_id)).map((so) => {
          const lines = safeJsonArray(so.lines);
          const orderedQty = lines.reduce((s, l) => s + num(l.qty), 0);
          const dispatchedQty = lines.reduce((s, l) => s + num(l.dispatchedQty), 0);
          return {
            source: 'CRM',
            orderNo: so.so_no,
            customer: so.customer_name || '-',
            orderedQty: round2(orderedQty),
            dispatchedQty: round2(dispatchedQty),
            pendingQty: Math.max(0, round2(orderedQty - dispatchedQty)),
            value: round2(num(so.grand_total)),
            dueDate: toIsoDate(safeJsonArray(so.delivery_schedule)[0]?.dueDate || so.so_date),
            status: so.status,
          };
        }),
      ];

      // 5. Sales Performance
      const targetsCfg = settings.sales_targets || {};
      const defaultTarget = num(targetsCfg.defaultMonthlyTarget, 0);
      const salesPerformance = users.map((u) => {
        const uWon = wonOpps.filter((o) => o.owner_id === u.id);
        const achieved = round2(uWon.reduce((s, o) => s + num(o.value), 0));
        const target = num(targetsCfg.byUser?.[u.id], defaultTarget);
        return {
          userId: u.id,
          salesPerson: u.name,
          role: u.role,
          dealsWon: uWon.length,
          achieved,
          target,
          achievementPct: target > 0 ? round2((achieved / target) * 100) : null,
        };
      }).filter((r) => r.dealsWon > 0 || r.target > 0 || !ownerId || r.userId === ownerId);

      // 6. Activity Report
      const fActs = activities.filter((a) => inDate(a.due_at) && matchOwner(a.assigned_to));
      const todayIso = toIsoDate(today);
      const activityReport = users.map((u) => {
        const mine = fActs.filter((a) => a.assigned_to === u.id);
        return {
          user: u.name,
          total: mine.length,
          calls: mine.filter((a) => a.activity_type === 'Call').length,
          visits: mine.filter((a) => a.activity_type === 'Visit').length,
          meetings: mine.filter((a) => a.activity_type === 'Meeting').length,
          emails: mine.filter((a) => a.activity_type === 'Email').length,
          overdueTasks: mine.filter((a) => a.status === 'Open' && toIsoDate(a.due_at) && toIsoDate(a.due_at) < todayIso).length,
        };
      }).filter((r) => r.total > 0);

      // 7. Complaint Analysis
      const fCmps = complaints.filter((cp) => inDate(cp.complaint_date || cp.created_at) && matchCustomer(cp.customer_id) && matchProd(cp.product_name));
      const cmpMap = {};
      for (const cp of fCmps) {
        const key = `${cp.product_name || 'General'}__${cp.defect_type}`;
        if (!cmpMap[key]) cmpMap[key] = { product: cp.product_name || 'General', defect: cp.defect_type, count: 0, totalDays: 0, closedCount: 0 };
        cmpMap[key].count += 1;
        if (cp.closed_at) {
          const days = Math.max(0, Math.round((new Date(cp.closed_at).getTime() - new Date(cp.created_at).getTime()) / 86400000));
          cmpMap[key].totalDays += days;
          cmpMap[key].closedCount += 1;
        }
      }
      const complaintAnalysis = Object.values(cmpMap).map((r) => ({
        product: r.product,
        defect: r.defect,
        count: r.count,
        avgDaysToClose: r.closedCount > 0 ? round2(r.totalDays / r.closedCount) : null,
      }));

      // Live ERP sales by region (NO double-counting invoiced Sales Orders!)
      const regionMap = {};
      const customerValMap = {};
      const productValMap = {};
      const erpBillDocs = erpOrders.filter((x) => ['Invoice', 'Tax Invoice', 'POS'].includes(x.type) && inDate(x.created_at) && matchCustomer(x.customer_id));
      const erpSoDocs = erpOrders.filter((x) => x.type === 'Sales Order' && inDate(x.created_at) && matchCustomer(x.customer_id));
      const effectiveDocs = erpBillDocs.length > 0 ? erpBillDocs : erpSoDocs;

      for (const o of erpSoDocs) {
        const reg = stateNameFromGstin(o.gstin, o.buyer_state_code || o.place_of_supply);
        if (!regionMap[reg]) regionMap[reg] = { region: reg, invoicedValue: 0, salesOrderValue: 0, docCount: 0 };
        regionMap[reg].salesOrderValue = round2(regionMap[reg].salesOrderValue + num(o.grand_total));
      }
      for (const o of erpBillDocs) {
        const reg = stateNameFromGstin(o.gstin, o.buyer_state_code || o.place_of_supply);
        if (!regionMap[reg]) regionMap[reg] = { region: reg, invoicedValue: 0, salesOrderValue: 0, docCount: 0 };
        regionMap[reg].invoicedValue = round2(regionMap[reg].invoicedValue + num(o.grand_total));
        regionMap[reg].docCount += 1;
      }
      const salesByRegion = Object.values(regionMap)
        .map((r) => ({
          ...r,
          value: round2(r.invoicedValue > 0 ? r.invoicedValue : r.salesOrderValue),
        }))
        .sort((a, b) => b.value - a.value);

      for (const o of effectiveDocs) {
        const cName = o.customer_name || 'Unknown';
        if (!customerValMap[cName]) customerValMap[cName] = { customer: cName, docs: 0, value: 0, basis: erpBillDocs.length > 0 ? 'Invoiced' : 'Sales Orders' };
        customerValMap[cName].docs += 1;
        customerValMap[cName].value = round2(customerValMap[cName].value + num(o.grand_total));
      }
      const topCustomers = Object.values(customerValMap).sort((a, b) => b.value - a.value).slice(0, 10);

      // Live sales by product (from customer_order_items of non-duplicated docs)
      const effIds = effectiveDocs.map((d) => d.id);
      if (effIds.length > 0) {
        const prodRows = await prisma.$queryRawUnsafe(`
          SELECT COALESCE(NULLIF(i.product_name,''), p.name, 'Product') AS product,
                 SUM(i.quantity)::float AS qty,
                 SUM(i.subtotal)::float AS value
          FROM customer_order_items i
          LEFT JOIN products p ON p.id = i.product_id
          WHERE i.order_id = ANY($1::text[]) AND COALESCE(i.is_packing_charge, false) = false
          GROUP BY 1
          ORDER BY value DESC
          LIMIT 15
        `, effIds).catch(() => []);
        for (const r of prodRows) {
          productValMap[r.product] = { product: r.product, qty: round2(num(r.qty)), value: round2(num(r.value)) };
        }
      }
      const salesByProduct = Object.values(productValMap);

      // Also include live ERP quotations count in summary metadata for transparency
      const liveErpQuotations = erpOrders.filter((x) => x.type === 'Quotation' && inDate(x.created_at) && matchCustomer(x.customer_id));

      res.json({
        funnel,
        quotationRegister,
        winLoss,
        orderBook,
        salesPerformance,
        activityReport,
        complaintAnalysis,
        salesByRegion,
        topCustomers,
        salesByProduct,
        meta: {
          revenueBasis: erpBillDocs.length > 0 ? 'Invoices' : 'Sales Orders',
          liveInvoicesCount: erpBillDocs.length,
          liveSalesOrdersCount: erpSoDocs.length,
          liveQuotationsCount: liveErpQuotations.length,
        },
      });
    } catch (err) { next(err); }
  }

  // ─────────────────────── 14. SETTINGS, PRICE LISTS, AUDIT LOG ───────────────────────
  async getTourStatus(req, res, next) {
    try {
      await ensureReady();
      const userId = getUserId(req);
      if (!userId) return res.json({ seen: false, seenAt: null });
      const [row] = await prisma.$queryRawUnsafe(
        `SELECT value_json FROM crm_settings WHERE key = 'crm_tour_seen_users' LIMIT 1`
      ).catch(() => []);
      const seenAt = row?.value_json?.[userId] || null;
      res.json({ seen: Boolean(seenAt), seenAt });
    } catch (err) { next(err); }
  }

  async markTourSeen(req, res, next) {
    try {
      await ensureReady();
      const userId = getUserId(req);
      if (!userId) return res.status(401).json({ message: 'Unauthorized' });
      const seen = req.body?.seen !== false;
      const nowIso = new Date().toISOString();
      if (seen) {
        await prisma.$executeRawUnsafe(
          `INSERT INTO crm_settings (key, value_json, updated_by, updated_at)
           VALUES ('crm_tour_seen_users', jsonb_build_object($1::text, $2::text), $3, NOW())
           ON CONFLICT (key) DO UPDATE SET
             value_json = COALESCE(crm_settings.value_json, '{}'::jsonb) || jsonb_build_object($1::text, $2::text),
             updated_by = $3,
             updated_at = NOW()`,
          userId, nowIso, getUserName(req)
        );
        return res.json({ seen: true, seenAt: nowIso });
      }
      await prisma.$executeRawUnsafe(
        `UPDATE crm_settings
         SET value_json = COALESCE(value_json, '{}'::jsonb) - $1::text,
             updated_by = $2,
             updated_at = NOW()
         WHERE key = 'crm_tour_seen_users'`,
        userId, getUserName(req)
      );
      res.json({ seen: false, seenAt: null });
    } catch (err) { next(err); }
  }

  async getSettings(req, res, next) {
    try {
      await ensureReady();
      const [settings, sequences, priceLists, auditLogs] = await Promise.all([
        getAllSettingsMap(),
        prisma.$queryRawUnsafe(`SELECT * FROM crm_sequences ORDER BY prefix ASC`),
        prisma.$queryRawUnsafe(`SELECT * FROM crm_price_lists WHERE is_active = true ORDER BY is_default DESC, name ASC`),
        prisma.$queryRawUnsafe(`SELECT * FROM crm_audit_logs ORDER BY created_at DESC LIMIT 100`),
      ]);
      const withPreview = (sequences || []).map((s) => ({
        ...s,
        preview: formatCrmNumber(s.prefix, s.next_num, s.padding),
      }));
      res.json({ settings, sequences: withPreview, priceLists, auditLogs });
    } catch (err) { next(err); }
  }

  async updateSetting(req, res, next) {
    try {
      await ensureReady();
      if (!isAdminRole(req.user?.role)) {
        return res.status(403).json({ message: 'Only Administrators can change CRM settings.' });
      }
      const { key } = req.params;
      const allowed = new Set(['stages', 'dropdowns', 'margin_rules', 'role_matrix', 'alerts', 'templates', 'sales_targets']);
      if (!allowed.has(key)) return res.status(400).json({ message: 'Invalid setting key.' });
      const [prev] = await prisma.$queryRawUnsafe(`SELECT value_json FROM crm_settings WHERE key = $1`, key);
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_settings (key, value_json, updated_by, updated_at) VALUES ($1, $2::jsonb, $3, NOW())
         ON CONFLICT (key) DO UPDATE SET value_json = $2::jsonb, updated_by = $3, updated_at = NOW()`,
        key, JSON.stringify(req.body.value ?? {}), getUserName(req)
      );
      await logCrmAudit(req, 'Setting', key, 'UPDATE', `Updated CRM setting: ${key}`, prev?.value_json || null, req.body.value);
      res.json({ ok: true, key, value: req.body.value });
    } catch (err) { next(err); }
  }

  async updateSequence(req, res, next) {
    try {
      await ensureReady();
      if (!isAdminRole(req.user?.role)) {
        return res.status(403).json({ message: 'Only Administrators can update number series.' });
      }
      const { prefix } = req.params;
      const { nextNum, padding, yearlyReset } = req.body;
      await prisma.$executeRawUnsafe(
        `UPDATE crm_sequences SET next_num = COALESCE($2, next_num), padding = COALESCE($3, padding),
         yearly_reset = COALESCE($4, yearly_reset), updated_at = NOW() WHERE prefix = $1`,
        prefix, nextNum ? parseInt(nextNum, 10) : null, padding ? parseInt(padding, 10) : null,
        yearlyReset !== undefined ? Boolean(yearlyReset) : null
      );
      await logCrmAudit(req, 'Sequence', prefix, 'UPDATE', `Updated number series ${prefix}`);
      const [updated] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_sequences WHERE prefix = $1`, prefix);
      res.json(updated ? { ...updated, preview: formatCrmNumber(updated.prefix, updated.next_num, updated.padding) } : updated);
    } catch (err) { next(err); }
  }

  async savePriceList(req, res, next) {
    try {
      await ensureReady();
      if (!isAdminRole(req.user?.role)) {
        return res.status(403).json({ message: 'Only Administrators can modify price lists.' });
      }
      const { id, name, financialYear, validFrom, validTo, isDefault, items } = req.body;
      if (!String(name || '').trim()) return res.status(400).json({ message: 'Price list name is required.' });
      const plId = id || newId();
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_price_lists (id, name, financial_year, valid_from, valid_to, is_default, items, created_by, updated_by)
         VALUES ($1,$2,$3,$4::date,$5::date,$6,$7::jsonb,$8,$8)
         ON CONFLICT (id) DO UPDATE SET name=$2, financial_year=$3, valid_from=$4::date, valid_to=$5::date,
           is_default=$6, items=$7::jsonb, updated_by=$8, updated_at=NOW()`,
        plId, String(name).trim(), financialYear || 'FY 2026-27',
        toIsoDate(validFrom), toIsoDate(validTo), Boolean(isDefault),
        JSON.stringify(safeJsonArray(items)), getUserId(req)
      );
      await logCrmAudit(req, 'PriceList', plId, id ? 'UPDATE' : 'CREATE', `Saved price list ${name}`);
      const [row] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_price_lists WHERE id = $1`, plId);
      res.json(row);
    } catch (err) { next(err); }
  }

  // ─────────────────────── SHARED NOTES & ATTACHMENTS ───────────────────────
  async listNotesAndAttachments(req, res, next) {
    try {
      await ensureReady();
      const { entityType, entityId } = req.params;
      const [notes, attachments] = await Promise.all([
        prisma.$queryRawUnsafe(`SELECT * FROM crm_notes WHERE entity_type = $1 AND entity_id = $2 AND is_active = true ORDER BY created_at DESC`, entityType, entityId),
        prisma.$queryRawUnsafe(`SELECT * FROM crm_attachments WHERE entity_type = $1 AND entity_id = $2 AND is_active = true ORDER BY created_at DESC`, entityType, entityId),
      ]);
      res.json({ notes, attachments });
    } catch (err) { next(err); }
  }

  async addNote(req, res, next) {
    try {
      await ensureReady();
      const { entityType, entityId } = req.params;
      const { body } = req.body;
      if (!String(body || '').trim()) return res.status(400).json({ message: 'Note text is required.' });
      const id = newId();
      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_notes (id, entity_type, entity_id, body, created_by, created_by_name) VALUES ($1,$2,$3,$4,$5,$6)`,
        id, entityType, entityId, String(body).trim(), getUserId(req), getUserName(req)
      );
      await logCrmAudit(
        req,
        entityType,
        entityId,
        'NOTE_ADD',
        `Note added: "${String(body).trim().slice(0, 140)}"`,
        null,
        { noteId: id }
      ).catch(() => {});
      const [row] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_notes WHERE id = $1`, id);
      res.status(201).json(row);
    } catch (err) { next(err); }
  }

  async uploadAttachment(req, res, next) {
    try {
      await ensureReady();
      const { entityType, entityId } = req.params;
      if (!req.file) return res.status(400).json({ message: 'No file uploaded.' });
      const pathMod = require('path');
      const id = newId();
      const moduleFolder = resolveCrmModuleFolder(entityType);

      // Resolve actual running number (LD-2627120001, CNT-2627120001, ACC-2627120001, TSK-2627120001, etc.)
      let recordNo = req.body?.recordNo || null;
      if (!recordNo) {
        const lookupMap = {
          leads: ['crm_leads', 'lead_no'],
          contacts: ['crm_contacts', 'contact_no'],
          accounts: ['crm_accounts', 'account_no'],
          campaigns: ['crm_campaigns', 'campaign_no'],
          tasks: ['crm_tasks', 'task_no'],
          meetings: ['crm_meetings', 'meeting_no'],
          calls: ['crm_calls', 'call_no'],
          opportunities: ['crm_opportunities', 'opp_no'],
          enquiries: ['crm_enquiries', 'enq_no'],
          quotations: ['crm_quotations', 'quote_no'],
          samples: ['crm_samples', 'sample_no'],
          orders: ['crm_sales_orders', 'so_no'],
          complaints: ['crm_complaints', 'cmp_no'],
        };
        const spec = lookupMap[moduleFolder];
        if (spec) {
          const [rec] = await prisma.$queryRawUnsafe(`SELECT ${spec[1]} AS no FROM ${spec[0]} WHERE id = $1 LIMIT 1`, entityId).catch(() => []);
          recordNo = rec?.no || null;
        }
      }

      const uploadsRoot = pathMod.join(__dirname, '../../../uploads');
      const relInitial = '/uploads/' + pathMod.relative(uploadsRoot, req.file.path).replace(/\\/g, '/').replace(/^\/+/, '');
      const baseSuffix = pathMod.basename(req.file.originalname || 'file', pathMod.extname(req.file.originalname || ''));
      const fileUrl = promoteCrmUploadToRecordFolder(relInitial, moduleFolder, recordNo || entityId, baseSuffix);

      await prisma.$executeRawUnsafe(
        `INSERT INTO crm_attachments (id, entity_type, entity_id, file_name, file_url, mime_type, size_bytes, category, revision, created_by, created_by_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        id, entityType, entityId, req.file.originalname, fileUrl,
        req.file.mimetype || null, req.file.size || 0,
        req.body?.category || 'General', req.body?.revision || null,
        getUserId(req), getUserName(req)
      );
      await logCrmAudit(
        req,
        entityType,
        entityId,
        'ATTACHMENT_ADD',
        `Attachment uploaded: ${req.file.originalname}`,
        null,
        { attachmentId: id, fileName: req.file.originalname }
      ).catch(() => {});
      const [row] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_attachments WHERE id = $1`, id);
      res.status(201).json(row);
    } catch (err) { next(err); }
  }

  /**
   * Safely unlink a file inside uploads/crm/ to reclaim disk storage space.
   * Rejects any path outside uploads/crm/ (prevents path traversal).
   */
  _deleteCrmUploadFile(fileUrl) {
    const fsMod = require('fs');
    const pathMod = require('path');
    if (!fileUrl || typeof fileUrl !== 'string') return { removed: false, freedBytes: 0, reason: 'EMPTY' };

    let clean = fileUrl.trim();
    // Strip origin if a full URL was stored
    try {
      if (/^https?:\/\//i.test(clean)) clean = new URL(clean).pathname;
    } catch {
      // keep raw
    }
    clean = clean.split('?')[0].split('#')[0];
    try { clean = decodeURIComponent(clean); } catch { /* ignore */ }
    if (!clean.startsWith('/uploads/crm/')) {
      return { removed: false, freedBytes: 0, reason: 'OUTSIDE_CRM_UPLOADS' };
    }

    const crmRoot = pathMod.resolve(__dirname, '../../../uploads/crm');
    const rel = clean.slice('/uploads/crm/'.length).replace(/^[/\\]+/, '');
    const resolved = pathMod.resolve(crmRoot, rel);
    if (!resolved.startsWith(crmRoot + pathMod.sep)) {
      return { removed: false, freedBytes: 0, reason: 'PATH_TRAVERSAL_BLOCKED' };
    }

    try {
      if (!fsMod.existsSync(resolved)) {
        return { removed: false, freedBytes: 0, reason: 'NOT_FOUND' };
      }
      const stat = fsMod.statSync(resolved);
      if (!stat.isFile()) return { removed: false, freedBytes: 0, reason: 'NOT_A_FILE' };
      const freedBytes = stat.size || 0;
      fsMod.unlinkSync(resolved);

      // Clean up empty record/draft subfolder (stop before removing module folders or crmRoot)
      let parent = pathMod.dirname(resolved);
      for (let depth = 0; depth < 2; depth += 1) {
        if (!parent.startsWith(crmRoot + pathMod.sep)) break;
        const parentRel = pathMod.relative(crmRoot, parent);
        if (!parentRel.includes(pathMod.sep)) break; // keep top-level module folder
        try {
          if (fsMod.readdirSync(parent).length === 0) {
            fsMod.rmdirSync(parent);
            parent = pathMod.dirname(parent);
          } else {
            break;
          }
        } catch {
          break;
        }
      }
      return { removed: true, freedBytes };
    } catch (err) {
      return { removed: false, freedBytes: 0, reason: err.code || 'UNLINK_ERROR' };
    }
  }

  async updateNote(req, res, next) {
    try {
      await ensureReady();
      const { entityType, entityId, noteId } = req.params;
      const body = String(req.body?.body || '').trim();
      if (!body) return res.status(400).json({ message: 'Note text is required.' });

      const [existing] = await prisma.$queryRawUnsafe(
        `SELECT * FROM crm_notes WHERE id = $1 AND entity_id = $2 LIMIT 1`,
        noteId, entityId
      );
      if (!existing) return res.status(404).json({ message: 'Note not found.' });

      await prisma.$executeRawUnsafe(
        `UPDATE crm_notes SET body = $1 WHERE id = $2`,
        body, noteId
      );
      await logCrmAudit(
        req,
        existing.entity_type || entityType,
        entityId,
        'NOTE_UPDATE',
        `Note updated: "${body.slice(0, 140)}"`,
        { body: existing.body },
        { noteId, body }
      ).catch(() => {});

      const [updated] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_notes WHERE id = $1`, noteId);
      res.json(updated);
    } catch (err) { next(err); }
  }

  async deleteNote(req, res, next) {
    try {
      await ensureReady();
      const { entityType, entityId, noteId } = req.params;

      const [existing] = await prisma.$queryRawUnsafe(
        `SELECT * FROM crm_notes WHERE id = $1 AND entity_id = $2 LIMIT 1`,
        noteId, entityId
      );
      if (!existing) return res.status(404).json({ message: 'Note not found.' });

      await prisma.$executeRawUnsafe(`DELETE FROM crm_notes WHERE id = $1`, noteId);
      await logCrmAudit(
        req,
        existing.entity_type || entityType,
        entityId,
        'NOTE_DELETE',
        `Note deleted: "${String(existing.body || '').slice(0, 140)}"`,
        { noteId, body: existing.body },
        null
      ).catch(() => {});

      res.json({ deleted: true, id: noteId });
    } catch (err) { next(err); }
  }

  async updateAttachment(req, res, next) {
    const fsMod = require('fs');
    const pathMod = require('path');
    let stagedFileUrl = null;
    try {
      await ensureReady();
      const { entityType, entityId, attachmentId } = req.params;

      const [existing] = await prisma.$queryRawUnsafe(
        `SELECT * FROM crm_attachments WHERE id = $1 AND entity_id = $2 LIMIT 1`,
        attachmentId, entityId
      );
      if (!existing) {
        if (req.file?.path) {
          try { fsMod.unlinkSync(req.file.path); } catch { /* ignore */ }
        }
        return res.status(404).json({ message: 'Attachment not found.' });
      }

      const nextRevision = req.body?.revision !== undefined
        ? (String(req.body.revision || '').trim() || null)
        : existing.revision;
      const nextCategory = req.body?.category !== undefined
        ? (String(req.body.category || '').trim() || 'General')
        : existing.category;

      let nextFileName = req.body?.fileName !== undefined
        ? String(req.body.fileName || '').trim()
        : existing.file_name;
      let nextFileUrl = existing.file_url;
      let nextMimeType = existing.mime_type;
      let nextSizeBytes = existing.size_bytes;

      if (req.file) {
        const moduleFolder = resolveCrmModuleFolder(existing.entity_type || entityType);
        const lookupMap = {
          leads: ['crm_leads', 'lead_no'],
          contacts: ['crm_contacts', 'contact_no'],
          accounts: ['crm_accounts', 'account_no'],
          campaigns: ['crm_campaigns', 'campaign_no'],
          tasks: ['crm_tasks', 'task_no'],
          meetings: ['crm_meetings', 'meeting_no'],
          calls: ['crm_calls', 'call_no'],
          opportunities: ['crm_opportunities', 'opp_no'],
          enquiries: ['crm_enquiries', 'enq_no'],
          quotations: ['crm_quotations', 'quote_no'],
          samples: ['crm_samples', 'sample_no'],
          orders: ['crm_sales_orders', 'so_no'],
          complaints: ['crm_complaints', 'cmp_no'],
        };
        let recordNo = req.body?.recordNo || null;
        const spec = lookupMap[moduleFolder];
        if (!recordNo && spec) {
          const [rec] = await prisma.$queryRawUnsafe(`SELECT ${spec[1]} AS no FROM ${spec[0]} WHERE id = $1 LIMIT 1`, entityId).catch(() => []);
          recordNo = rec?.no || null;
        }
        const uploadsRoot = pathMod.join(__dirname, '../../../uploads');
        const relInitial = '/uploads/' + pathMod.relative(uploadsRoot, req.file.path).replace(/\\/g, '/').replace(/^\/+/, '');
        const baseSuffix = pathMod.basename(req.file.originalname || 'file', pathMod.extname(req.file.originalname || ''));
        stagedFileUrl = promoteCrmUploadToRecordFolder(relInitial, moduleFolder, recordNo || entityId, baseSuffix);
        nextFileUrl = stagedFileUrl;
        nextFileName = req.body?.fileName && String(req.body.fileName).trim()
          ? String(req.body.fileName).trim()
          : req.file.originalname;
        nextMimeType = req.file.mimetype || null;
        nextSizeBytes = req.file.size || 0;
      } else if (!nextFileName) {
        return res.status(400).json({ message: 'File name is required.' });
      }

      await prisma.$executeRawUnsafe(
        `UPDATE crm_attachments
         SET file_name = $1, file_url = $2, mime_type = $3, size_bytes = $4, category = $5, revision = $6
         WHERE id = $7`,
        nextFileName, nextFileUrl, nextMimeType, nextSizeBytes, nextCategory, nextRevision, attachmentId
      );

      // Delete old file from disk ONLY after DB update succeeded and no other row references it
      let storageResult = { removed: false, freedBytes: 0 };
      if (req.file && existing.file_url && existing.file_url !== nextFileUrl) {
        const [{ cnt } = { cnt: 0 }] = await prisma.$queryRawUnsafe(
          `SELECT COUNT(*)::int AS cnt FROM crm_attachments WHERE file_url = $1`,
          existing.file_url
        );
        if (Number(cnt || 0) === 0) {
          storageResult = this._deleteCrmUploadFile(existing.file_url);
        }
      }

      await logCrmAudit(
        req,
        existing.entity_type || entityType,
        entityId,
        'ATTACHMENT_UPDATE',
        req.file
          ? `Attachment replaced: ${existing.file_name} → ${nextFileName}`
          : `Attachment updated: ${nextFileName}`,
        { fileName: existing.file_name, revision: existing.revision, fileUrl: existing.file_url },
        { attachmentId, fileName: nextFileName, revision: nextRevision, freedBytes: storageResult.freedBytes }
      ).catch(() => {});

      const [updated] = await prisma.$queryRawUnsafe(`SELECT * FROM crm_attachments WHERE id = $1`, attachmentId);
      res.json({
        ...updated,
        oldFileRemoved: storageResult.removed,
        freedBytes: storageResult.freedBytes,
      });
    } catch (err) {
      // Roll back newly staged replacement file on error so no orphan file remains
      if (stagedFileUrl) {
        this._deleteCrmUploadFile(stagedFileUrl);
      } else if (req.file?.path) {
        try { fsMod.unlinkSync(req.file.path); } catch { /* ignore */ }
      }
      next(err);
    }
  }

  async deleteAttachment(req, res, next) {
    try {
      await ensureReady();
      const { entityType, entityId, attachmentId } = req.params;

      const [existing] = await prisma.$queryRawUnsafe(
        `SELECT * FROM crm_attachments WHERE id = $1 AND entity_id = $2 LIMIT 1`,
        attachmentId, entityId
      );
      if (!existing) return res.status(404).json({ message: 'Attachment not found.' });

      await prisma.$executeRawUnsafe(`DELETE FROM crm_attachments WHERE id = $1`, attachmentId);

      // Verify no other attachment row shares this physical file before deleting from disk
      const [{ cnt } = { cnt: 0 }] = existing.file_url
        ? await prisma.$queryRawUnsafe(
          `SELECT COUNT(*)::int AS cnt FROM crm_attachments WHERE file_url = $1`,
          existing.file_url
        )
        : [{ cnt: 0 }];

      const storageResult = Number(cnt || 0) === 0
        ? this._deleteCrmUploadFile(existing.file_url)
        : { removed: false, freedBytes: 0, reason: 'SHARED_FILE' };

      await logCrmAudit(
        req,
        existing.entity_type || entityType,
        entityId,
        'ATTACHMENT_DELETE',
        `Attachment deleted: ${existing.file_name}`,
        { attachmentId, fileName: existing.file_name, sizeBytes: existing.size_bytes },
        { storageDeleted: storageResult.removed, freedBytes: storageResult.freedBytes }
      ).catch(() => {});

      res.json({
        deleted: true,
        id: attachmentId,
        fileName: existing.file_name,
        storageDeleted: storageResult.removed,
        freedBytes: storageResult.freedBytes,
        storageReason: storageResult.reason || null,
      });
    } catch (err) { next(err); }
  }
}

module.exports = new CrmOpsController();
