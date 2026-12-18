const express = require('express');
const { z } = require('zod');
const prisma = require('../../database/prisma');
const authenticateToken = require('../../middlewares/auth.middleware');
const roleMiddleware = require('../../middlewares/role.middleware');
const workflowNotifications = require('../notifications/workflow.notifications');
const { generateReferenceNo } = require('../../utils/referenceGenerator');

const { getNextBatchForRM, receivePOAndProcess, resolveBatchUomId, cleanupPOReceiptsAndBatches, autoHealMultiItemGrnBatches } = require('./grn.helper');

const router = express.Router();

// ─────────────────────── PO STATUS UPDATE ───────────────────────
// PATCH /api/grn/po/:id/status — Update PO status (PENDING / DRAFT → ORDERED → RECEIVED)
const updateStatusSchema = z.object({
  status: z.enum(['PENDING', 'ORDERED', 'RECEIVED', 'DRAFT']),
});

router.patch('/po/:id/status',
  authenticateToken,
  roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT']),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      let { status } = updateStatusSchema.parse(req.body);
      if (status === 'DRAFT') status = 'PENDING';

      const existing = await prisma.rawMaterialPO.findUnique({ where: { id }, include: { supplier: true, uom: true } });
      if (!existing) return res.status(404).json({ error: 'Purchase Order not found' });
      if (existing.status === 'DELETED') return res.status(409).json({ error: 'Cannot update a deleted PO' });

      let finalStatus = status;

      // 1. If transitioning to RECEIVED, run the receipt & lab/inventory process
      if (status === 'RECEIVED') {
        const procResult = await prisma.$transaction(async (tx) => {
          return await receivePOAndProcess({ po: existing, reqUserId: req.user.id, tx });
        }, { maxWait: 15000, timeout: 30000 });
        finalStatus = procResult.finalPoStatus || 'APPROVED';
      } else if (status === 'PENDING') {
        // 2. Reverting to DRAFT (PENDING): completely clean up all receipts, batches, lab tests, and revert RM inventory stock
        await prisma.$transaction(async (tx) => {
          await cleanupPOReceiptsAndBatches({ poId: id, tx });
          await tx.rawMaterialPO.update({
            where: { id },
            data: { status: 'PENDING', deliveredStatus: 'PENDING', totalReceivedQty: 0 }
          });
        }, { maxWait: 15000, timeout: 30000 });
        finalStatus = 'PENDING';
      } else if (status === 'ORDERED') {
        // 3. Reverting to ORDERED (e.g. Undo Receive): clean up any receipts/batches/lab tests and revert stock, then set status to ORDERED
        await prisma.$transaction(async (tx) => {
          await cleanupPOReceiptsAndBatches({ poId: id, tx });
          await tx.rawMaterialPO.update({
            where: { id },
            data: { status: 'ORDERED', deliveredStatus: 'PENDING', totalReceivedQty: 0 }
          });
        }, { maxWait: 15000, timeout: 30000 });
        finalStatus = 'ORDERED';
      } else {
        await prisma.rawMaterialPO.update({
          where: { id },
          data: { status: finalStatus }
        });
      }

      const updated = await prisma.rawMaterialPO.findUnique({
        where: { id },
        include: {
          supplier: true,
          uom: true,
          user: { select: { name: true } },
          inventoryBatches: { include: { uom: true }, orderBy: { createdAt: 'desc' } },
          grnReceives: { include: { items: true, inventoryBatches: true, labTest: { include: { testResults: true } } }, orderBy: { createdAt: 'desc' } }
        }
      });

      // Audit log
      const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || 'unknown';
      await prisma.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'STATUS_UPDATE',
          tableName: 'RawMaterialPO',
          recordId: id,
          oldValue: { status: existing.status },
          newValue: { status: finalStatus },
          ip: clientIp,
        }
      });

      // Notify Material Receiver if status changed to ORDERED or RECEIVED
      try {
        await workflowNotifications.triggerPOStatusChanged?.({
          poId: id,
          referenceNo: updated.referenceNo,
          rmName: updated.name,
          newStatus: finalStatus,
          actorName: req.user.name || req.user.email,
          actorId: req.user.id,
          actorRole: req.user.role,
        });
      } catch (e) {
        console.error('Notification error on status change:', e.message);
      }

      res.json(updated);
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      next(error);
    }
  }
);

// ─────────────────────── UPCOMING DELIVERIES ───────────────────────
// GET /api/grn/upcoming — POs with status ORDERED or PARTIALLY_RECEIVED awaiting deliveries
router.get('/upcoming',
  authenticateToken,
  roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT']),
  async (req, res, next) => {
    try {
      const pos = await prisma.rawMaterialPO.findMany({
        where: {
          status: { in: ['ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'APPROVED'] },
        },
        orderBy: { updatedAt: 'desc' },
        include: { supplier: true, uom: true, user: { select: { name: true } } }
      });

      // Check all GRNs for these POs
      const poIds = pos.map(p => p.id);
      const allGrns = await prisma.gRNReceive.findMany({
        where: { poId: { in: poIds } },
        include: { 
          items: true,
          receiver: { select: { name: true } },
          labTest: { select: { overallDecision: true, labNotes: true } }
        },
        orderBy: { receivedDate: 'desc' }
      });

      const grnMap = {};
      allGrns.forEach(g => {
        if (!grnMap[g.poId]) grnMap[g.poId] = [];
        grnMap[g.poId].push(g);
      });

      const result = pos
        .map(po => {
          let grns = grnMap[po.id] || [];

          // CRITICAL CONSISTENCY FOR ORDERED POs:
          // A PO in ORDERED status is awaiting delivery from scratch.
          // It cannot have residual GRNs, batches, or deliveredStatus === 'FULLY_DELIVERED' from a prior received state.
          if (po.status === 'ORDERED') {
            if (grns.length > 0 || po.deliveredStatus === 'FULLY_DELIVERED' || Number(po.totalReceivedQty || 0) > 0) {
              cleanupPOReceiptsAndBatches({ poId: po.id, tx: prisma }).catch(err => {
                console.error(`[UPCOMING DELIVERIES] Cleanup error for ORDERED PO ${po.referenceNo}:`, err);
              });
              grns = [];
            }
          }

          const latestGrn = grns[0] || null;

          const totalOrderedQty = po.items && Array.isArray(po.items) && po.items.length > 0
            ? po.items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0)
            : (Number(po.quantity) || 0);

          const totalReceivedQty = po.status === 'ORDERED'
            ? 0
            : grns.reduce((sum, g) => sum + g.items.reduce((s, it) => s + (Number(it.actualReceivedQty) || 0), 0), 0);
          const pendingQty = Math.max(0, totalOrderedQty - totalReceivedQty);
          
          // Strict user-controlled fulfillment:
          // A PO is ONLY fully delivered when its deliveredStatus is explicitly 'FULLY_DELIVERED'
          // (set via the "Mark Purchase Order as Fully Delivered" toggle or manual Mark Delivered action).
          const isPartialStatus = po.deliveredStatus === 'PARTIALLY_DELIVERED' || po.status === 'PARTIALLY_RECEIVED';
          const isFullyDelivered = po.status !== 'ORDERED' && !isPartialStatus && (
            po.deliveredStatus === 'FULLY_DELIVERED' || po.status === 'RECEIVED' || po.status === 'APPROVED'
          );
          const isPartiallyReceived = !isFullyDelivered && (
            po.deliveredStatus === 'PARTIALLY_DELIVERED' || po.status === 'PARTIALLY_RECEIVED' || totalReceivedQty > 0
          );
          const effectiveDeliveredStatus = po.status === 'ORDERED'
            ? (totalReceivedQty > 0 ? 'PARTIALLY_DELIVERED' : 'PENDING')
            : (isFullyDelivered ? 'FULLY_DELIVERED' : (isPartiallyReceived ? 'PARTIALLY_DELIVERED' : (po.deliveredStatus || 'PENDING')));

          // Enrich item list with per-item received and pending quantities across prior shipments
          const enrichedItems = Array.isArray(po.items) && po.items.length > 0
            ? po.items.map(it => {
                const itemIdentifier = it.rmId || it.code || it.id;
                const itemOrderedQty = Number(it.quantity) || 0;
                
                const itemReceivedQty = grns.reduce((sum, g) => {
                  if (!g.items || !Array.isArray(g.items)) return sum;
                  const matches = g.items.filter(gi => 
                    gi.rmId === itemIdentifier || 
                    gi.rmId === it.rmId || 
                    gi.rmId === it.code || 
                    gi.rmId === it.id || 
                    (gi.rmName && it.name && gi.rmName.trim().toLowerCase() === it.name.trim().toLowerCase())
                  );
                  return sum + matches.reduce((s, m) => s + (Number(m.actualReceivedQty) || 0), 0);
                }, 0);

                const itemPendingQty = Math.max(0, itemOrderedQty - itemReceivedQty);
                const isComplete = itemReceivedQty >= itemOrderedQty && itemOrderedQty > 0;

                return {
                  ...it,
                  orderedQty: itemOrderedQty,
                  receivedQty: itemReceivedQty,
                  pendingQty: itemPendingQty,
                  isComplete,
                };
              })
            : po.items;

          return {
            id: po.id,
            referenceNo: po.referenceNo,
            rmId: po.rmId,
            name: po.name,
            quantity: po.quantity,
            totalOrderedQty,
            totalReceivedQty,
            pendingQty,
            deliveredStatus: effectiveDeliveredStatus,
            isPartiallyReceived,
            isFullyDelivered,
            amount: po.amount,
            uom: po.uom,
            supplierName: po.supplier?.name || null,
            supplierPhone: po.supplier?.phone || null,
            expectedDelivery: po.expectedDelivery,
            status: po.status,
            createdAt: po.createdAt,
            updatedAt: po.updatedAt,
            grnId: latestGrn?.id || null,
            hasGrn: grns.length > 0,
            grnStatus: latestGrn?.status || null,
            receivedDate: latestGrn?.receivedDate || null,
            amountPaid: latestGrn?.amountPaid || null,
            refundAmount: latestGrn?.refundAmount || null,
            receiptCount: grns.length,
            grnList: grns.map(g => ({
              id: g.id,
              referenceNo: g.referenceNo,
              receivedDate: g.receivedDate,
              createdAt: g.createdAt,
              status: g.status,
              inventoryStatus: (g.status === 'LAB_APPROVED' || g.inventoryStatus === 'UPLOADED') ? 'UPLOADED' : (g.inventoryStatus || 'NOT_UPLOADED'),
              invoiceNumber: g.invoiceNumber,
              lrNumber: g.lrNumber,
              receivedQty: g.items?.reduce((s, it) => s + (Number(it.actualReceivedQty) || 0), 0) || 0,
              isFinalDelivery: g.isFinalDelivery,
              receiverName: g.receiver?.name || null,
              labDecision: g.labTest?.overallDecision || null,
              labNotes: g.labTest?.labNotes || null,
              items: g.items?.map(it => ({
                id: it.id,
                rmName: it.rmName,
                expectedQty: it.expectedQty,
                actualReceivedQty: it.actualReceivedQty,
                batchNumber: it.batchNumber,
                status: it.status,
              })) || []
            })),
            items: enrichedItems,
            vehicleNumber: po.vehicleNumber || null,
            transporterName: po.transporterName || null,
            transportMode: po.transportMode || 'ROAD',
            ewayBillNo: po.ewayBillNo || null,
            ewayBillDate: po.ewayBillDate || null,
            supplierInvoiceNo: po.supplierInvoiceNo || null,
            supplierInvoiceDate: po.supplierInvoiceDate || null,
          };
        })
        // Exclude LAB_REJECTED single entries if rejected entirely
        .filter(item => item.grnStatus !== 'LAB_REJECTED' || item.status === 'PARTIALLY_RECEIVED');

      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);

// ─────────────────────── NEXT BATCH PER RAW MATERIAL ───────────────────────
// GET /api/grn/next-batch/:rmId — Get next sequential batch number for a raw material
router.get('/next-batch/:rmId',
  authenticateToken,
  async (req, res, next) => {
    try {
      const { rmId } = req.params;
      const { rmName } = req.query;
      const result = await getNextBatchForRM(rmId, rmName);
      res.json(result);
    } catch (error) {
      next(error);
    }
  }
);

// ─────────────────────── GRN RECEIVE DELIVERY ───────────────────────
// POST /api/grn/receive — Submit a receive delivery form (supports partial & multi-shipment deliveries)
const receiveSchema = z.object({
  poId: z.string().uuid(),
  receivedDate: z.string().min(1),
  isFinalDelivery: z.boolean().default(false),
  deliveryType: z.string().optional().default('FULL'), // 'FULL' | 'PARTIAL' | 'FINAL'

  // Transport details
  vehicleNumber: z.string().optional().nullable(),
  driverName: z.string().optional().nullable(),
  transporterName: z.string().optional().nullable(),
  transportMode: z.string().optional().nullable(),
  lrNumber: z.string().optional().nullable(),
  invoiceNumber: z.string().optional().nullable(),
  invoiceDate: z.string().optional().nullable(),
  challanNumber: z.string().optional().nullable(),

  items: z.array(z.object({
    rmId: z.string().min(1),
    rmName: z.string().min(1),
    expectedQty: z.coerce.number().nonnegative(),
    actualReceivedQty: z.coerce.number().nonnegative(),
    returnQty: z.coerce.number().nonnegative().default(0),
    batchNumber: z.string().optional().nullable(),
    mfgDate: z.string().optional().nullable(),
    expiryDate: z.string().optional().nullable(),
    inspectionStatus: z.string().optional().nullable().default('ACCEPTED'),
    coaRequired: z.boolean().default(false),
    coaNumber: z.string().optional().nullable(),
    rejectedQty: z.coerce.number().nonnegative().default(0),
    rejectionReason: z.string().optional().nullable(),
    labTestRequired: z.boolean().default(true),
    weight: z.any().optional().nullable(),
    batches: z.array(z.any()).optional().nullable(),
  })).min(1),
  amountPaid: z.coerce.number().nonnegative(),
  refundAmount: z.coerce.number().nonnegative().default(0),
  discrepancyNotes: z.string().optional().nullable(),
});

router.post('/receive',
  authenticateToken,
  roleMiddleware(['MAIN_MASTER', 'MATERIALS_RECEIVER']),
  async (req, res, next) => {
    try {
      const data = receiveSchema.parse(req.body);

      const po = await prisma.rawMaterialPO.findUnique({
        where: { id: data.poId },
        include: { supplier: true, uom: true }
      });
      if (!po) return res.status(404).json({ error: 'Purchase Order not found' });
      if (!['ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED'].includes(po.status) && po.deliveredStatus !== 'PARTIALLY_DELIVERED') {
        return res.status(409).json({ error: 'PO must be in ORDERED or PARTIALLY_RECEIVED status to log delivery' });
      }
      if (po.deliveredStatus === 'FULLY_DELIVERED') {
        return res.status(409).json({ error: 'This Purchase Order has already been marked as fully delivered.' });
      }

      // STRICT PO ITEM VALIDATION:
      // Ensure every item being received is an authorized line item on this Purchase Order
      const poItemsList = Array.isArray(po.items) && po.items.length > 0
        ? po.items
        : [{ id: po.rmId, rmId: po.rmId, name: po.name, quantity: po.quantity }];

      for (const item of data.items) {
        const itemIdentifier = String(item.rmId || '').trim();
        const itemCleanName = String(item.rmName || '').trim().toLowerCase();

        const matchesPo = poItemsList.some(pi => {
          const piId = String(pi.id || '').trim();
          const piRmId = String(pi.rmId || '').trim();
          const piCode = String(pi.code || '').trim();
          const piName = String(pi.name || '').trim().toLowerCase();

          return (
            (itemIdentifier && (itemIdentifier === piId || itemIdentifier === piRmId || itemIdentifier === piCode)) ||
            (itemCleanName && piName && (itemCleanName === piName || itemCleanName.includes(piName) || piName.includes(itemCleanName))) ||
            (itemIdentifier && po.rmId && itemIdentifier === String(po.rmId).trim()) ||
            (itemCleanName && po.name && itemCleanName === String(po.name).trim().toLowerCase())
          );
        });

        if (!matchesPo) {
          return res.status(400).json({
            error: `Item "${item.rmName}" (${item.rmId}) is not an ordered line item on Purchase Order ${po.referenceNo}. Goods receipt can only accept materials ordered on this PO.`
          });
        }
      }

      // DUPLICATE / OVER-DELIVERY GUARD:
      const priorGrns = await prisma.gRNReceive.findMany({
        where: { poId: po.id },
        include: { items: true }
      });
      const totalOrderedQty = poItemsList.reduce((sum, pi) => sum + (Number(pi.quantity) || 0), 0);
      const totalAlreadyReceived = priorGrns.reduce(
        (sum, g) => sum + (g.items || []).reduce((s, gi) => s + (Number(gi.actualReceivedQty) || 0), 0),
        0
      );
      if (totalAlreadyReceived >= totalOrderedQty && totalOrderedQty > 0 && po.deliveredStatus === 'FULLY_DELIVERED') {
        return res.status(400).json({
          error: `Purchase Order ${po.referenceNo} is already 100% fulfilled (${totalAlreadyReceived} / ${totalOrderedQty}). Additional goods receipts cannot be created.`
        });
      }

      // Resolve true RawMaterial UUIDs for each item so rmId is NEVER a raw code string
      for (const item of data.items) {
        let rmRecord = await prisma.rawMaterial.findFirst({
          where: { OR: [{ id: item.rmId }, { code: item.rmId }] }
        });
        if (!rmRecord && item.rmName) {
          rmRecord = await prisma.rawMaterial.findFirst({
            where: { name: { equals: item.rmName, mode: 'insensitive' } }
          });
        }
        if (rmRecord) {
          item.rmId = rmRecord.id;
        }
      }

      // Check if all items in this receipt are exempt from lab testing
      const isAllExempt = data.items.every(item => item.labTestRequired === false);
      const initialStatus = isAllExempt ? 'LAB_APPROVED' : 'PENDING_LAB';
      const initialInvStatus = isAllExempt ? 'UPLOADED' : 'NOT_UPLOADED';

      const { grn, pr } = await prisma.$transaction(async (tx) => {
        const referenceNo = await generateReferenceNo(tx, 'GRNReceive', 'GRN');

        // Expand multi-batch items so every batch split gets its own traceable item record
        const expandedItems = [];
        for (const item of data.items) {
          if (Array.isArray(item.batches) && item.batches.length > 0) {
            item.batches.forEach((b, bIdx) => {
              const bQty = Number(b.quantity ?? b.batchQuantity ?? 0);
              expandedItems.push({
                rmId: item.rmId,
                rmName: item.rmName,
                expectedQty: bIdx === 0 ? item.expectedQty : 0,
                actualReceivedQty: bQty,
                returnQty: bIdx === 0 ? (item.returnQty || item.rejectedQty || 0) : 0,
                batchNumber: (b.batchNumber || item.batchNumber || '').trim() || null,
                weight: b.weight || item.weight || null,
                mfgBatchNo: b.mfgBatchNo || item.mfgBatchNo || null,
                mfgDate: b.mfgDate ? new Date(b.mfgDate) : (item.mfgDate ? new Date(item.mfgDate) : null),
                expiryDate: b.expDate ? new Date(b.expDate) : (item.expiryDate ? new Date(item.expiryDate) : null),
                inspectionStatus: item.inspectionStatus || 'ACCEPTED',
                coaRequired: !!item.coaRequired,
                coaNumber: item.coaNumber || null,
                rejectedQty: bIdx === 0 ? (item.rejectedQty || 0) : 0,
                rejectionReason: item.rejectionReason || null,
                labTestRequired: item.labTestRequired !== false,
              });
            });
          } else {
            expandedItems.push({
              rmId: item.rmId,
              rmName: item.rmName,
              expectedQty: item.expectedQty,
              actualReceivedQty: item.actualReceivedQty,
              returnQty: item.returnQty || item.rejectedQty || 0,
              batchNumber: item.batchNumber || null,
              weight: item.weight || null,
              mfgBatchNo: item.mfgBatchNo || null,
              mfgDate: item.mfgDate ? new Date(item.mfgDate) : null,
              expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
              inspectionStatus: item.inspectionStatus || 'ACCEPTED',
              coaRequired: !!item.coaRequired,
              coaNumber: item.coaNumber || null,
              rejectedQty: item.rejectedQty || 0,
              rejectionReason: item.rejectionReason || null,
              labTestRequired: item.labTestRequired !== false,
            });
          }
        }

        const g = await tx.gRNReceive.create({
          data: {
            referenceNo,
            poId: data.poId,
            receivedDate: new Date(data.receivedDate),
            amountPaid: data.amountPaid,
            refundAmount: data.refundAmount,
            discrepancyNotes: data.discrepancyNotes || null,
            receivedBy: req.user.id,
            status: initialStatus,
            inventoryStatus: initialInvStatus,
            isExempt: isAllExempt,
            deliveryType: data.deliveryType || (data.isFinalDelivery ? 'FINAL' : 'PARTIAL'),
            isFinalDelivery: !!data.isFinalDelivery,
            vehicleNumber: data.vehicleNumber || null,
            driverName: data.driverName || null,
            transporterName: data.transporterName || null,
            transportMode: data.transportMode || 'ROAD',
            lrNumber: data.lrNumber || null,
            invoiceNumber: data.invoiceNumber || null,
            invoiceDate: data.invoiceDate ? new Date(data.invoiceDate) : null,
            challanNumber: data.challanNumber || null,
            isShortDelivery: data.items.some(i => Number(i.actualReceivedQty) < Number(i.expectedQty)),
            items: {
              create: expandedItems.map(item => ({
                rmId: item.rmId,
                rmName: item.rmName,
                expectedQty: item.expectedQty,
                actualReceivedQty: item.actualReceivedQty,
                returnQty: item.returnQty,
                batchNumber: item.batchNumber,
                weight: item.weight,
                mfgBatchNo: item.mfgBatchNo,
                mfgDate: item.mfgDate,
                expiryDate: item.expiryDate,
                inspectionStatus: item.inspectionStatus,
                coaRequired: item.coaRequired,
                coaNumber: item.coaNumber,
                rejectedQty: item.rejectedQty,
                rejectionReason: item.rejectionReason,
                labTestRequired: item.labTestRequired,
              }))
            }
          },
          include: { items: true, po: { include: { supplier: true, uom: true } } }
        });

        // FOR ALL ITEMS THAT ARE LAB TEST EXEMPT: DIRECT INVENTORY UPDATE AT RECEIPT!
        for (const item of expandedItems) {
          if (item.labTestRequired === false) {
            const acceptedQty = Math.max(0, Number(item.actualReceivedQty) - Number(item.rejectedQty || item.returnQty || 0));
            if (acceptedQty <= 0) continue;

            // Strategy 1: Match RawMaterial by code or id
            let rm = await tx.rawMaterial.findFirst({
              where: { OR: [{ code: item.rmId }, { id: item.rmId }] }
            });
            const poItem = Array.isArray(po.items) ? po.items.find(pi => pi.id === item.rmId || pi.rmId === item.rmId) : null;
            if (!rm && (poItem?.category || item.category)) {
              const cat = poItem?.category || item.category;
              rm = await tx.rawMaterial.findFirst({
                where: {
                  name: { equals: item.rmName || po.name, mode: 'insensitive' },
                  category: { name: { equals: cat, mode: 'insensitive' } }
                }
              });
            }
            if (!rm && item.rmName) {
              rm = await tx.rawMaterial.findFirst({ where: { name: { equals: item.rmName, mode: 'insensitive' } } });
            }
            if (!rm && po.name) {
              rm = await tx.rawMaterial.findFirst({ where: { name: { equals: po.name, mode: 'insensitive' } } });
            }

            if (rm) {
              await tx.rawMaterial.update({
                where: { id: rm.id },
                data: { currentStock: { increment: acceptedQty } }
              });

              // Create or increment InventoryBatch per item
              let batchNum = item.batchNumber?.trim();
              const cleanRM = (item.rmName || rm.name || 'RM').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);
              const oldShort = cleanRM.slice(0, 8);
              if (batchNum && cleanRM.length > 8 && batchNum.startsWith(`BATCH-${oldShort}-`)) {
                batchNum = batchNum.replace(new RegExp(`^BATCH-${oldShort}-`, 'i'), `BATCH-${cleanRM}-`);
              }
              if (!batchNum) {
                const auto = await getNextBatchForRM(item.rmId, item.rmName, tx);
                batchNum = auto.batchNumber;
              }

              const existingForGrnRm = await tx.inventoryBatch.findFirst({
                where: { grnId: g.id, rawMaterialId: rm.id, batchNumber: batchNum }
              });
              if (existingForGrnRm) {
                console.log(`[EXEMPT ITEM] InventoryBatch ${existingForGrnRm.batchNumber} already exists for GRN ${g.id} & RM ${rm.id}; skipping duplicate creation.`);
              } else {
                const existingBatch = await tx.inventoryBatch.findUnique({ where: { batchNumber: batchNum } });
                if (existingBatch && existingBatch.poId === po.id && existingBatch.rawMaterialId === rm.id) {
                  // Exactly same raw material delivering with same batch within this PO: increment stock quantity in batch
                  await tx.inventoryBatch.update({
                    where: { id: existingBatch.id },
                    data: {
                      receivedQty: { increment: item.actualReceivedQty },
                      netQty: { increment: acceptedQty }
                    }
                  });
                  console.log(`[EXEMPT ITEM] InventoryBatch ${batchNum} incremented for ${item.rmName} (+${acceptedQty})`);
                } else {
                  let uniqueBatchNum = batchNum;
                  if (existingBatch) {
                    // Batch number already taken by another material or another PO:
                    // Generate next unique batch number for this material
                    const auto = await getNextBatchForRM(item.rmId, item.rmName, tx);
                    uniqueBatchNum = auto.batchNumber;
                    while (await tx.inventoryBatch.findUnique({ where: { batchNumber: uniqueBatchNum } })) {
                      const cleanCode = (rm.name || item.rmName || rm.code || item.rmId || 'RM').replace(/[^a-zA-Z0-9]/g, '').slice(0, 24);
                      uniqueBatchNum = `${batchNum}-${cleanCode}-${Date.now().toString().slice(-4)}`;
                    }
                  }

                  const category = await tx.rMCategory.findUnique({ where: { id: rm.categoryId } });
                  const batchUomId = await resolveBatchUomId(item, rm, po, tx);

                  await tx.inventoryBatch.create({
                    data: {
                      batchNumber: uniqueBatchNum,
                      poId: g.poId,
                      grnId: g.id,
                      rawMaterialId: rm.id,
                      rawMaterialName: item.rmName || rm.name,
                      rmCategory: category?.name || null,
                      supplierId: po.supplierId || null,
                      receivedQty: item.actualReceivedQty,
                      sampleQty: 0,
                      netQty: acceptedQty,
                      uomId: batchUomId,
                      storageLocation: null,
                      mfgDate: item.mfgDate ? new Date(item.mfgDate) : null,
                      expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
                      weight: item.weight || null,
                      mfgBatchNo: item.mfgBatchNo || null,
                      status: 'AVAILABLE',
                      addedBy: req.user.id,
                    }
                  });
                  console.log(`[EXEMPT ITEM] InventoryBatch ${uniqueBatchNum} created at receipt for ${item.rmName} (+${acceptedQty})`);
                }
              }
            }
          }
        }

        // Calculate cumulative received quantity across all GRNs for this PO
        const priorGrns = await tx.gRNReceive.findMany({
          where: { poId: data.poId, id: { not: g.id } },
          include: { items: true }
        });
        const priorReceivedQty = priorGrns.reduce((sum, grn) => sum + grn.items.reduce((s, it) => s + Number(it.actualReceivedQty || 0), 0), 0);
        const currentReceivedQty = data.items.reduce((s, it) => s + Number(it.actualReceivedQty || 0), 0);
        const cumulativeReceivedQty = priorReceivedQty + currentReceivedQty;

        const totalOrderedQty = po.items && Array.isArray(po.items) && po.items.length > 0
          ? po.items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0)
          : (Number(po.quantity) || 0);

        // Respect the user's explicit "Mark Purchase Order as Fully Delivered" toggle (`isFinalDelivery`).
        // Unless `isFinalDelivery === true`, keep the PO in PARTIALLY_RECEIVED / PARTIALLY_DELIVERED
        // so it remains active in Upcoming Deliveries ("Receive Pending") for future shipments.
        const isFullyReceived = data.isFinalDelivery === true;
        const newPoStatus = isFullyReceived
          ? (isAllExempt ? 'APPROVED' : 'RECEIVED')
          : 'PARTIALLY_RECEIVED';
        const newDeliveredStatus = isFullyReceived ? 'FULLY_DELIVERED' : 'PARTIALLY_DELIVERED';

        await tx.rawMaterialPO.update({
          where: { id: data.poId },
          data: {
            status: newPoStatus,
            totalReceivedQty: cumulativeReceivedQty,
            deliveredStatus: newDeliveredStatus,
          }
        });

        // Check if any item has returnQty > 0 or rejectedQty > 0
        const returnItems = data.items
          .filter(item => Number(item.returnQty || item.rejectedQty || 0) > 0)
          .map(item => {
            let itemUom = '';
            if (po.items && Array.isArray(po.items)) {
              const poItem = po.items.find(pi => pi.rmId === item.rmId || pi.name === item.rmName);
              if (poItem?.uomLabel) itemUom = poItem.uomLabel;
              else if (poItem?.unit) itemUom = poItem.unit;
            }
            return {
              rmId: item.rmId,
              rmName: item.rmName,
              returnQty: Number(item.rejectedQty || item.returnQty),
              reason: item.rejectionReason || 'Rejected during receipt inspection',
              uom: itemUom || g.po?.uom?.abbreviation || null,
            };
          });

        let pRecord = null;
        if (returnItems.length > 0) {
          const prRefNo = await generateReferenceNo(tx, 'PurchaseReturn', 'PR');
          const totalReturnQty = returnItems.reduce((s, i) => s + i.returnQty, 0);

          pRecord = await tx.purchaseReturn.create({
            data: {
              referenceNo: prRefNo,
              poId: g.poId,
              grnId: g.id,
              returnQty: totalReturnQty,
              uom: g.po?.uom?.abbreviation || null,
              returnReason: 'QTY_MISMATCH',
              reasonDescription: data.discrepancyNotes || 'Immediate return logged during GRN receipt',
              initiatedBy: 'RECEIVER_INITIATED',
              status: 'CLOSED',
              createdBy: req.user.id,
              items: returnItems,
              returnDate: new Date(data.receivedDate),
            }
          });
        }

        return { grn: g, pr: pRecord, cumulativeReceivedQty, isFullyReceived, newPoStatus, newDeliveredStatus };
      }, { maxWait: 15000, timeout: 30000 });

      // Notify
      try {
        await workflowNotifications.triggerGRNSubmitted?.({
          rmId: po.rmId,
          rmName: po.name,
          receivedQty: data.items.reduce((s, i) => s + i.actualReceivedQty, 0),
          uom: po.uom?.abbreviation || 'units',
          receivedAmount: data.amountPaid,
          healthCondition: 'GOOD',
          confirmationStatus: 'APPROVED',
          grnId: grn.id,
          poId: po.id,
          actorName: req.user.name || req.user.email,
          actorId: req.user.id,
          actorRole: req.user.role,
        });
      } catch (e) {
        console.error('GRN notification error:', e.message);
      }

      res.status(201).json({
        ...grn,
        isExempt: isAllExempt,
        message: isAllExempt
          ? 'Material(s) are Lab Test Exempt. Delivery logged and uploaded directly to inventory stock!'
          : 'GRN submitted. Items requiring lab testing have been queued for Lab Assistant.'
      });
    } catch (error) {
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      next(error);
    }
  }
);

// ─────────────────────── MARK PO AS FULLY DELIVERED ───────────────────────
// PATCH /api/grn/po/:poId/mark-fully-delivered — Close delivery loop manually
router.patch('/po/:poId/mark-fully-delivered',
  authenticateToken,
  roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER']),
  async (req, res, next) => {
    try {
      const { poId } = req.params;
      const po = await prisma.rawMaterialPO.findUnique({
        where: { id: poId },
        include: { grnReceives: true }
      });
      if (!po) return res.status(404).json({ error: 'Purchase Order not found' });

      const hasPendingLab = Array.isArray(po.grnReceives) && po.grnReceives.some(g => !g.isExempt && g.status !== 'LAB_APPROVED');
      const newStatus = po.status === 'PARTIALLY_RECEIVED'
        ? (hasPendingLab ? 'RECEIVED' : 'APPROVED')
        : po.status;

      const updated = await prisma.rawMaterialPO.update({
        where: { id: poId },
        data: {
          deliveredStatus: 'FULLY_DELIVERED',
          status: newStatus
        }
      });

      // Audit log
      const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || 'unknown';
      await prisma.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'STATUS_UPDATE',
          tableName: 'RawMaterialPO',
          recordId: poId,
          oldValue: { deliveredStatus: po.deliveredStatus, status: po.status },
          newValue: { deliveredStatus: 'FULLY_DELIVERED', status: newStatus },
          ip: clientIp,
        }
      });

      res.json({ message: 'Purchase Order marked as fully delivered.', po: updated });
    } catch (error) {
      next(error);
    }
  }
);


// GET /api/grn/receive/:id — Get a specific GRN
router.get('/receive/:id',
  authenticateToken,
  roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT']),
  async (req, res, next) => {
    try {
      const { id } = req.params;
      const grn = await prisma.gRNReceive.findFirst({
        where: {
          OR: [
            { id },
            { referenceNo: id }
          ]
        },
        include: {
          items: true,
          po: { include: { supplier: true, uom: true, user: { select: { name: true } } } },
          receiver: { select: { name: true, role: true } },
          inventoryBatches: { include: { uom: true }, orderBy: { createdAt: 'desc' } },
          labTest: {
            include: {
              testResults: {
                orderBy: { createdAt: 'asc' }
              }
            }
          },
        }
      });
      if (!grn) return res.status(404).json({ error: 'GRN not found' });

      // Multi-Item GRN Auto-Healing: Ensure every accepted item in this GRN has an active InventoryBatch record
      await autoHealMultiItemGrnBatches(grn, prisma);

      // Fetch all sibling GRNs for this PO if available
      let allGrnsForPO = [];
      if (grn.poId) {
        allGrnsForPO = await prisma.gRNReceive.findMany({
          where: { poId: grn.poId },
          include: {
            items: true,
            receiver: { select: { name: true, role: true } },
            labTest: {
              select: {
                id: true,
                status: true,
                overallDecision: true
              }
            },
            inventoryBatches: { include: { uom: true }, orderBy: { createdAt: 'desc' } }
          },
          orderBy: { receivedDate: 'desc' }
        });
      }

      const mapped = {
        ...grn,
        inventoryStatus: (grn.status === 'LAB_APPROVED' || grn.inventoryStatus === 'UPLOADED') ? 'UPLOADED' : (grn.inventoryStatus || 'NOT_UPLOADED'),
        allGrns: allGrnsForPO.map(g => ({
          ...g,
          inventoryStatus: (g.status === 'LAB_APPROVED' || g.inventoryStatus === 'UPLOADED') ? 'UPLOADED' : (g.inventoryStatus || 'NOT_UPLOADED'),
          totalReceivedQty: g.items?.reduce((s, it) => s + (Number(it.actualReceivedQty) || 0), 0) || 0
        }))
      };
      res.json(mapped);
    } catch (error) {
      next(error);
    }
  }
);

// GET /api/grn/receive — List all GRNs
router.get('/receive',
  authenticateToken,
  roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'MATERIALS_RECEIVER', 'LAB_ASSISTANT']),
  async (req, res, next) => {
    try {
      const grns = await prisma.gRNReceive.findMany({
        where: {
          po: {
            status: {
              notIn: ['PENDING', 'DELETED']
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        include: {
          items: true,
          po: { include: { supplier: true, uom: true } },
          receiver: { select: { name: true } },
          inventoryBatches: { include: { uom: true }, orderBy: { createdAt: 'desc' } },
          labTest: { select: { id: true, status: true, overallDecision: true, overrideReason: true, labNotes: true, sampleQty: true, categoryParams: true, testedBy: true, approvedBy: true, approvedAt: true, createdAt: true, updatedAt: true } },
        }
      });
      const mapped = grns.map(g => ({
        ...g,
        inventoryStatus: (g.status === 'LAB_APPROVED' || g.inventoryStatus === 'UPLOADED') ? 'UPLOADED' : (g.inventoryStatus || 'NOT_UPLOADED')
      }));
      res.json(mapped);
    } catch (error) {
      next(error);
    }
  }
);

// ─────────────────────── LAB TEST ───────────────────────
// POST /api/grn/lab-test — Submit lab test results for a GRN
const labTestSchema = z.object({
  grnId: z.string().uuid(),
  testResults: z.array(z.object({
    grnItemId: z.string().uuid(),
    rmId: z.string(),
    rmName: z.string(),
    expiryDate: z.string().min(1).refine(val => {
      const d = new Date(val);
      return !isNaN(d.getTime()) && d.getFullYear() <= 9999 && d.getFullYear() >= 1900;
    }, { message: "Invalid expiry date or year out of range (1900-9999)" }),
    testNotes: z.string().optional(),
    passed: z.boolean(),
    needTesting: z.boolean().default(true),
    rmLabCategoryId: z.string().uuid().optional().nullable(),
    categoryParams: z.record(z.string(), z.any()).optional().nullable(),
  })).min(1),
  overallDecision: z.enum(['APPROVED', 'REJECTED', 'NEED_SAMPLE']),
  sampleQty: z.coerce.number().nonnegative().optional().default(0),
  labNotes: z.string().optional(),
  rmLabCategoryId: z.string().uuid().optional(),
  categoryParams: z.record(z.string(), z.any()).optional(),
  isDraft: z.boolean().default(false),
});

router.post('/lab-test',
  authenticateToken,
  roleMiddleware(['MAIN_MASTER', 'LAB_ASSISTANT']),
  async (req, res, next) => {
    try {
      const data = labTestSchema.parse(req.body);

      if (!data.isDraft) {
        for (const tr of data.testResults) {
          if (tr.needTesting !== false) {
            if (!tr.rmLabCategoryId) {
              return res.status(400).json({ error: `RM Lab Category is required for material: ${tr.rmName}` });
            }

            const cat = await prisma.rMLabCategory.findUnique({
              where: { id: tr.rmLabCategoryId },
              include: { requiredResults: true }
            });
            if (!cat) {
              return res.status(400).json({ error: `Selected RM Lab Category not found for material: ${tr.rmName}` });
            }

            const params = tr.categoryParams || {};

            // If category has requiredResults defined, all must be filled
            if (cat.requiredResults && cat.requiredResults.length > 0) {
              for (const p of cat.requiredResults) {
                const val = params[p.paramName];
                if (val === undefined || val === null || String(val).trim() === '') {
                  return res.status(400).json({
                    error: `RM test parameter "${p.paramName}" is mandatory and cannot be empty for ${tr.rmName}.`
                  });
                }
              }
            } else if (cat.labTests && cat.labTests.length > 0) {
              for (const testName of cat.labTests) {
                const val = params[testName];
                if (val === undefined || val === null || String(val).trim() === '') {
                  return res.status(400).json({
                    error: `RM test parameter "${testName}" is mandatory and cannot be empty for ${tr.rmName}.`
                  });
                }
              }
            } else {
              const nonEmpties = Object.values(params).filter(v => v !== undefined && v !== null && String(v).trim() !== '');
              if (nonEmpties.length === 0) {
                return res.status(400).json({
                  error: `RM test parameters are required and cannot be empty for ${tr.rmName}.`
                });
              }
            }
          }
        }
      }

      const grn = await prisma.gRNReceive.findUnique({
        where: { id: data.grnId },
        include: { items: true, po: { include: { uom: true } }, labTest: true }
      });
      if (!grn) return res.status(404).json({ error: 'GRN not found' });
      if (!['PENDING_LAB', 'LAB_RESAMPLE'].includes(grn.status)) return res.status(409).json({ error: 'GRN is not pending lab test' });

      const pendingLowStockAlerts = [];

      const labTest = await prisma.$transaction(async (tx) => {
        if (grn.labTest) {
          // Delete old usages, results and test record to avoid foreign key errors
          try {
            await tx.labInventoryUsage.deleteMany({ where: { labTestId: grn.labTest.id } });
          } catch (_) {}
          await tx.gRNLabTestResult.deleteMany({ where: { labTestId: grn.labTest.id } });
          await tx.gRNLabTest.delete({ where: { id: grn.labTest.id } });
        }

        // Create lab test record
        const lt = await tx.gRNLabTest.create({
          data: {
            grnId: data.grnId,
            status: data.isDraft ? 'IN_PROGRESS' : 'APPROVED',
            overallDecision: data.overallDecision,
            sampleQty: Number(data.sampleQty || 0),
            labNotes: data.labNotes || null,
            testedBy: req.user.id,
            ...(data.rmLabCategoryId && { rmLabCategoryId: data.rmLabCategoryId }),
            ...(data.categoryParams && { categoryParams: data.categoryParams }),
            testResults: {
              create: data.testResults.map(tr => ({
                grnItemId: tr.grnItemId,
                rmId: tr.rmId,
                rmName: tr.rmName,
                expiryDate: new Date(tr.expiryDate),
                testNotes: tr.testNotes || null,
                passed: tr.needTesting === false ? true : tr.passed,
                needTesting: tr.needTesting !== false,
                rmLabCategoryId: tr.rmLabCategoryId || null,
                categoryParams: tr.categoryParams || null,
              }))
            }
          },
          include: { testResults: true }
        });

        // Update GRN status, stock, inventory batch and PO ONLY if this is NOT a draft batch
        if (!data.isDraft) {
          const newGrnStatus = data.overallDecision === 'APPROVED' ? 'LAB_APPROVED' : 
                               data.overallDecision === 'REJECTED' ? 'LAB_REJECTED' : 'LAB_RESAMPLE';
          const grnUpdateData = { status: newGrnStatus };
          if (data.overallDecision === 'APPROVED') {
            grnUpdateData.inventoryStatus = 'UPLOADED';
          }
          await tx.gRNReceive.update({ where: { id: data.grnId }, data: grnUpdateData });

          // If approved, update RM stock for each item
          if (data.overallDecision === 'APPROVED') {
            const allActiveUoms = await tx.uOM.findMany({ where: { isActive: true } });

            for (const item of grn.items) {
              // Skip items that were marked labTestRequired === false (already stocked at receipt!)
              if (item.labTestRequired === false) {
                console.log(`[LAB APPROVED] Skipping stock update for EXEMPT item (already stocked at receipt): ${item.rmName}`);
                continue;
              }

              // Find test result of this item to see if it passed or did not need testing
              const trResult = data.testResults.find(tr => tr.grnItemId === item.id);
              const isPassed = trResult ? (trResult.needTesting === false || trResult.passed === true) : true;

              if (!isPassed) {
                console.log(`[LAB APPROVED] Skipping stock update for FAILED raw material: ${item.rmName} (rmId: ${item.rmId})`);
                continue;
              }

              // Strategy 1: Match by code or id
              let rm = await tx.rawMaterial.findFirst({
                where: { OR: [{ code: item.rmId }, { id: item.rmId }] }
              });

              // Strategy 2: Match by PO item category & name
              const poItem = Array.isArray(grn.po?.items) ? grn.po.items.find(pi => pi.id === item.rmId || pi.rmId === item.rmId) : null;
              if (!rm && (poItem?.category || item.category)) {
                const cat = poItem?.category || item.category;
                rm = await tx.rawMaterial.findFirst({
                  where: {
                    name: { equals: item.rmName || grn.po?.name, mode: 'insensitive' },
                    category: { name: { equals: cat, mode: 'insensitive' } }
                  }
                });
              }

              // Strategy 3: Match by PO material name or GRN item rmName as a fallback
              if (!rm && grn.po?.name) {
                rm = await tx.rawMaterial.findFirst({
                  where: { name: { equals: grn.po.name, mode: 'insensitive' } }
                });
              }

              if (!rm && item.rmName) {
                rm = await tx.rawMaterial.findFirst({
                  where: { name: { equals: item.rmName, mode: 'insensitive' } }
                });
              }

              if (rm) {
                const netQty = Number(item.actualReceivedQty) - Number(item.returnQty || 0);
                const updatedRm = await tx.rawMaterial.update({
                  where: { id: rm.id },
                  data: { currentStock: { increment: netQty } }
                });

                console.log(`[LAB APPROVED] Stock updated for PASSED/EXEMPT item: ${rm.name} +${netQty} → new stock: ${updatedRm.currentStock}`);

                // Queue alert if still at or below alert level (executed post-commit)
                if (Number(updatedRm.currentStock) <= Number(updatedRm.alertLevel)) {
                  pendingLowStockAlerts.push({
                    rmId: rm.id,
                    rmName: rm.name,
                    currentStock: updatedRm.currentStock,
                    reorderLevel: updatedRm.alertLevel,
                  });
                }
              } else {
                console.warn(
                  `[LAB APPROVED] WARNING: Could not find RawMaterial to update stock.`,
                  `GRN item rmId="${item.rmId}", rmName="${item.rmName}", PO name="${grn.po?.name}".`,
                  `Ensure RawMaterial.code or RawMaterial.name matches the PO material.`
                );
              }
            }

            // Auto-create InventoryBatch for each approved item
            for (const item of grn.items) {
              // Skip items that were marked labTestRequired === false (batch already created at receipt!)
              if (item.labTestRequired === false) {
                console.log(`[LAB APPROVED] Skipping batch creation for EXEMPT item (batch already created at receipt): ${item.rmName}`);
                continue;
              }

              const trResult = data.testResults.find(tr => tr.grnItemId === item.id);
              const isPassed = trResult ? (trResult.needTesting === false || trResult.passed === true) : true;
              if (!isPassed) continue;

              let rm = await tx.rawMaterial.findFirst({
                where: { OR: [{ code: item.rmId }, { id: item.rmId }] }
              });
              const poItem = Array.isArray(grn.po?.items) ? grn.po.items.find(pi => pi.id === item.rmId || pi.rmId === item.rmId) : null;
              if (!rm && (poItem?.category || item.category)) {
                const cat = poItem?.category || item.category;
                rm = await tx.rawMaterial.findFirst({
                  where: {
                    name: { equals: item.rmName || grn.po?.name, mode: 'insensitive' },
                    category: { name: { equals: cat, mode: 'insensitive' } }
                  }
                });
              }
              if (!rm && item.rmName) {
                rm = await tx.rawMaterial.findFirst({ where: { name: { equals: item.rmName, mode: 'insensitive' } } });
              }
              if (!rm && grn.po?.name) {
                rm = await tx.rawMaterial.findFirst({ where: { name: { equals: grn.po.name, mode: 'insensitive' } } });
              }

              let batchNum = item.batchNumber;
              const cleanRM = (item.rmName || rm?.name || grn.po?.name || 'RM').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);
              const oldShort = cleanRM.slice(0, 8);
              if (batchNum && cleanRM.length > 8 && batchNum.startsWith(`BATCH-${oldShort}-`)) {
                batchNum = batchNum.replace(new RegExp(`^BATCH-${oldShort}-`, 'i'), `BATCH-${cleanRM}-`);
              }
              if (!batchNum) {
                const auto = await getNextBatchForRM(item.rmId, item.rmName, tx);
                batchNum = auto.batchNumber;
              }

              const targetRmId = rm?.id || item.rmId || 'unknown';
              const existingBatch = await tx.inventoryBatch.findFirst({
                where: { grnId: grn.id, rawMaterialId: targetRmId }
              });

              if (!existingBatch) {
                let candidateBatchNum = batchNum;
                let clash = await tx.inventoryBatch.findUnique({ where: { batchNumber: candidateBatchNum } });
                let counter = 1;
                while (clash) {
                  candidateBatchNum = `${batchNum}-${counter}`;
                  clash = await tx.inventoryBatch.findUnique({ where: { batchNumber: candidateBatchNum } });
                  counter++;
                }
                batchNum = candidateBatchNum;

                const netQty = Math.max(0, Number(item.actualReceivedQty) - Number(item.returnQty || item.rejectedQty || 0));
                const category = rm ? await tx.rMCategory.findUnique({ where: { id: rm.categoryId } }) : null;
                const finalExpiry = trResult?.expiryDate ? new Date(trResult.expiryDate) : (item.expiryDate || null);
                let batchUomId = await resolveBatchUomId(item, rm, grn.po, tx, allActiveUoms);
                if (!batchUomId) {
                  batchUomId = allActiveUoms[0]?.id;
                }

                await tx.inventoryBatch.create({
                  data: {
                    batchNumber: batchNum,
                    poId: grn.poId,
                    grnId: grn.id,
                    rawMaterialId: rm?.id || item.rmId || 'unknown',
                    rawMaterialName: item.rmName || grn.po?.name || 'Unknown',
                    rmCategory: category?.name || null,
                    supplierId: grn.po?.supplierId || null,
                    receivedQty: item.actualReceivedQty,
                    sampleQty: Number(data.sampleQty || 0),
                    netQty,
                    uomId: batchUomId,
                    storageLocation: null,
                    mfgDate: item.mfgDate || null,
                    expiryDate: finalExpiry,
                    weight: item.weight || null,
                    mfgBatchNo: item.mfgBatchNo || null,
                    status: 'AVAILABLE',
                    addedBy: req.user.id,
                  }
                });
                console.log(`[LAB APPROVED] InventoryBatch ${batchNum} created for item ${item.rmName}`);
              }
            }

            // Update PO status ONLY if this GRN was marked as Final Delivery (or PO already marked FULLY_DELIVERED).
            // Partial deliveries remain PARTIALLY_RECEIVED / PARTIALLY_DELIVERED so remaining qty stays in Upcoming Deliveries.
            const targetPo = await tx.rawMaterialPO.findUnique({ where: { id: grn.poId } });
            if (targetPo) {
              const shouldFinalizePo = Boolean(grn.isFinalDelivery) || targetPo.deliveredStatus === 'FULLY_DELIVERED';
              await tx.rawMaterialPO.update({
                where: { id: grn.poId },
                data: shouldFinalizePo
                  ? { status: 'APPROVED', deliveredStatus: 'FULLY_DELIVERED' }
                  : { status: 'PARTIALLY_RECEIVED', deliveredStatus: 'PARTIALLY_DELIVERED' }
              });
            }
          }
        }

        return lt;
      }, { maxWait: 15000, timeout: 30000 });

      // Run pending low stock alerts outside the transaction
      for (const alert of pendingLowStockAlerts) {
        try {
          await workflowNotifications.triggerRMLowStockAlert(alert);
        } catch (e) {
          console.error('Low stock notification error:', e.message);
        }
      }

      // Notify lab result only if finalized
      if (!data.isDraft) {
        try {
          const firstItem = grn.items[0];
          if (data.overallDecision === 'APPROVED') {
            await workflowNotifications.triggerLabRMApproved({
              rmId: grn.po?.rmId || firstItem?.rmId,
              rmName: grn.po?.name || firstItem?.rmName,
              labTestId: labTest.id,
              fat: 0, protein: 0, moisture: 0, acidity: 0,
              notes: data.labNotes || '',
              grnId: data.grnId,
              actorName: req.user.name || req.user.email,
              actorId: req.user.id,
              actorRole: req.user.role,
            });
          } else if (data.overallDecision === 'REJECTED') {
            await workflowNotifications.triggerLabRMRejected({
              rmId: grn.po?.rmId || firstItem?.rmId,
              rmName: grn.po?.name || firstItem?.rmName,
              labTestId: labTest.id,
              notes: data.labNotes || '',
              actorName: req.user.name || req.user.email,
              actorId: req.user.id,
              actorRole: req.user.role,
            });
          }
        } catch (e) {
          console.error('Lab notification error:', e.message);
        }
      }

      res.status(201).json(labTest);
    } catch (error) {
      console.error('[LAB TEST ROUTE ERROR]:', error);
      if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
      next(error);
    }
  }
);

// GET /api/grn/lab-tests — Pending lab tests list
router.get('/lab-tests',
  authenticateToken,
  roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT', 'MATERIALS_RECEIVER']),
  async (req, res, next) => {
    try {
      // 1. Self-healing cleanup: if any GRN exists whose PO is currently PENDING (e.g. from manual DB query or draft revert), clean it up immediately
      const draftPosWithGrns = await prisma.rawMaterialPO.findMany({
        where: { status: 'PENDING' },
        select: { id: true, grnReceives: { select: { id: true } } }
      });
      for (const p of draftPosWithGrns) {
        if (p.grnReceives && p.grnReceives.length > 0) {
          try {
            await prisma.$transaction(async (tx) => {
              await cleanupPOReceiptsAndBatches({ poId: p.id, tx });
            });
          } catch (err) {
            console.error(`[GRN AUTO-CLEANUP] Failed to cleanup ghost GRNs for PO ${p.id}:`, err);
          }
        }
      }

      // 2. Query pending lab tests (including re-samples requested) strictly excluding PENDING and DELETED POs
      const grns = await prisma.gRNReceive.findMany({
        where: {
          status: { in: ['PENDING_LAB', 'LAB_RESAMPLE'] },
          po: {
            status: {
              notIn: ['PENDING', 'DELETED']
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        include: {
          items: true,
          po: { include: { supplier: true, uom: true } },
          receiver: { select: { name: true } },
        }
      });
      res.json(grns);
    } catch (error) {
      next(error);
    }
  }
);

// GET /api/grn/lab-results — All lab results
router.get('/lab-results',
  authenticateToken,
  roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT']),
  async (req, res, next) => {
    try {
      const { testingRequiredOnly } = req.query;
      const labTests = await prisma.gRNLabTest.findMany({
        where: {
          grn: {
            po: {
              status: {
                notIn: ['PENDING', 'DELETED']
              }
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        include: {
          testResults: true,
          grn: {
            include: {
              items: true,
              po: { include: { supplier: true } },
              receiver: { select: { name: true } },
            }
          },
          tester: { select: { name: true } },
        }
      });

      if (testingRequiredOnly === 'true') {
        // Return only lab tests that have at least one material where testing was required
        const filtered = labTests
          .filter(lt => (lt.testResults || []).some(tr => tr.needTesting !== false))
          .map(lt => ({
            ...lt,
            testResults: (lt.testResults || []).filter(tr => tr.needTesting !== false)
          }));
        return res.json(filtered);
      }

      res.json(labTests);
    } catch (error) {
      next(error);
    }
  }
);

router.getNextBatchForRM = getNextBatchForRM;
module.exports = router;
module.exports.getNextBatchForRM = getNextBatchForRM;
