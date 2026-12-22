const express = require('express');
const { z } = require('zod');
const prisma = require('../../database/prisma');
const authenticateToken = require('../../middlewares/auth.middleware');
const roleMiddleware = require('../../middlewares/role.middleware');
const notificationService = require('../notifications/notifications.service');
const stockReservationService = require('../../services/stockReservation.service');
const { getNextBatchForRM } = require('../grn/grn.helper');
const { syncParentBatchAggregate } = require('./services/standardProductionDay.service');
const {
  reconcileProductionBatchRmSync,
  syncProductionBatchRmUsageAtomic,
} = require('./services/productionRmSync.service');
const { resolveAllocatedLotBaseQty, resolveUsageQtyToBase } = require('../../utils/rmUomNormalize');
const { filterAndRankFuzzy } = require('../../utils/smartFuzzyMatch');

const router = express.Router();

const cache = {};
const CACHE_TTL = 3000; // 3 seconds cache
const activeRequests = {};

const clearProductionCache = (needle = '') => {
  Object.keys(cache).forEach((k) => {
    if (!needle || k.includes(needle)) delete cache[k];
  });
};

const cacheMiddleware = (req, res, next) => {
  if (req.method !== 'GET' || req.path?.includes('qc-queue')) {
    return next();
  }
  const cacheKey = `${req.user?.role || 'anonymous'}:${req.originalUrl}`;
  const now = Date.now();
  const entry = cache[cacheKey];
  if (entry && (now - entry.timestamp) < CACHE_TTL) {
    res.setHeader('X-Cache', 'HIT');
    return res.json(entry.data);
  }

  // Request Coalescing (Singleflight Pattern)
  if (activeRequests[cacheKey]) {
    activeRequests[cacheKey].push(res);
    return;
  }

  activeRequests[cacheKey] = [];

  const originalJson = res.json;
  res.json = function (body) {
    if (res.statusCode >= 200 && res.statusCode < 300) {
      cache[cacheKey] = {
        timestamp: Date.now(),
        data: body
      };
    }

    const queue = activeRequests[cacheKey] || [];
    delete activeRequests[cacheKey];

    for (const pendingRes of queue) {
      try {
        pendingRes.setHeader('X-Cache', 'HIT-COALESCED');
        originalJson.call(pendingRes, body);
      } catch (err) {
        console.error('Coalesced response error:', err);
      }
    }

    return originalJson.call(this, body);
  };

  res.setHeader('X-Cache', 'MISS');
  next();
};

// Helper to generate unique production batch reference (PRODYYYYMMDD-XXXX)
const generateBatchReference = async (tx, inputDate = new Date()) => {
  const d = inputDate ? new Date(inputDate) : new Date();
  const validDate = isNaN(d.getTime()) ? new Date() : d;
  
  const year = validDate.getFullYear().toString();
  const month = String(validDate.getMonth() + 1).padStart(2, '0');
  const day = String(validDate.getDate()).padStart(2, '0');
  const datePrefix = `PROD${year}${month}${day}`;
  const searchPattern = `${datePrefix}-%`;

  const result = await tx.$queryRaw`
    SELECT reference_no FROM production_batches 
    WHERE reference_no LIKE ${searchPattern}
    ORDER BY reference_no DESC 
    LIMIT 1 
    FOR UPDATE
  `;
  const lastRecord = Array.isArray(result) && result.length > 0 ? result[0] : null;

  let nextNumber = 1;
  if (lastRecord && lastRecord.reference_no) {
    const lastNumberStr = lastRecord.reference_no.replace(`${datePrefix}-`, '');
    const parsed = parseInt(lastNumberStr, 10);
    if (!isNaN(parsed)) {
      nextNumber = parsed + 1;
    }
  }

  let candidate = `${datePrefix}-${String(nextNumber).padStart(4, '0')}`;
  while (true) {
    const existing = await tx.productionBatchNew.findUnique({
      where: { referenceNo: candidate },
      select: { id: true }
    });
    if (!existing) break;
    nextNumber++;
    candidate = `${datePrefix}-${String(nextNumber).padStart(4, '0')}`;
  }

  return candidate;
};

// Helper to check stock levels and trigger alerts
const checkAndNotifyStockAlerts = async (productId, tx) => {
  const product = await tx.finishedProduct.findUnique({
    where: { id: productId },
    include: { stockLevels: true, unit: true }
  });
  if (!product) return;

  const stockLevel = product.stockLevels[0];
  if (!stockLevel) return;

  // Calculate current stock
  const sumIn = await tx.productStockMovement.aggregate({
    where: { productId, direction: 1 },
    _sum: { quantity: true }
  });
  const sumOut = await tx.productStockMovement.aggregate({
    where: { productId, direction: -1 },
    _sum: { quantity: true }
  });

  const currentStock = Number(sumIn._sum.quantity || 0) - Number(sumOut._sum.quantity || 0);
  const minLevel = Number(stockLevel.minLevel);
  const reorderPoint = Number(stockLevel.reorderPoint);

  if (currentStock < minLevel) {
    await notificationService.createNotification({
      type: 'STOCK_CRITICAL',
      recipient_roles: ['PRODUCTION_STAFF', 'MAIN_MASTER'],
      sender_role: 'SYSTEM',
      sender_id: 'system',
      reference_type: 'PRODUCT_STOCK',
      reference_id: productId,
      message: `CRITICAL: ${product.name} stock at ${currentStock} ${product.unit.abbreviation} — below minimum level of ${minLevel}. Immediate production required.`,
      metadata: { productId, currentStock, minLevel }
    }, tx);
  } else if (currentStock < reorderPoint) {
    await notificationService.createNotification({
      type: 'STOCK_REORDER',
      recipient_roles: ['PRODUCTION_STAFF', 'MAIN_MASTER'],
      sender_role: 'SYSTEM',
      sender_id: 'system',
      reference_type: 'PRODUCT_STOCK',
      reference_id: productId,
      message: `${product.name} stock at ${currentStock} ${product.unit.abbreviation} — below reorder point of ${reorderPoint}. Schedule production.`,
      metadata: { productId, currentStock, reorderPoint }
    }, tx);
  }
};

// GET /api/production/qc-queue - Batches & multi-day runs pending QC
router.get('/qc-queue', authenticateToken, roleMiddleware(['MAIN_MASTER', 'LAB_ASSISTANT', 'SUPERVISOR', 'PRODUCTION_STAFF']), async (req, res, next) => {
  try {
    // Also detect any batches that have a Day awaiting QC (including Paused multi-day runs)
    let pendingDayBatchIds = [];
    let pendingDaysByBatch = {};
    try {
      const pendingDayRows = await prisma.$queryRawUnsafe(`
        SELECT d.id, d.batch_id, d.day_no, d.day_label, d.day_batch_code, d.total_output_qty,
               COALESCE(
                 json_agg(json_build_object(
                   'id', o.id,
                   'productId', o.product_id,
                   'productName', o.product_name,
                   'uom', o.uom,
                   'productBatchNo', o.product_batch_no,
                   'productSerialNo', o.product_serial_no,
                   'actualYield', o.actual_yield
                 ) ORDER BY o.seq) FILTER (WHERE o.id IS NOT NULL),
                 '[]'::json
               ) AS outputs
        FROM production_batch_days d
        LEFT JOIN production_batch_day_outputs o ON o.day_id = d.id
        WHERE d.qc_status = 'PENDING'
        GROUP BY d.id
        ORDER BY d.batch_id, d.day_no ASC;
      `);
      for (const r of pendingDayRows || []) {
        pendingDayBatchIds.push(r.batch_id);
        if (!pendingDaysByBatch[r.batch_id]) pendingDaysByBatch[r.batch_id] = [];
        pendingDaysByBatch[r.batch_id].push({
          dayId: r.id,
          dayNo: Number(r.day_no),
          dayLabel: r.day_label || `Day ${r.day_no}`,
          dayBatchCode: r.day_batch_code,
          totalOutputQty: Number(r.total_output_qty || 0),
          outputs: Array.isArray(r.outputs) ? r.outputs : []
        });
      }
    } catch (_) {}

    const batches = await prisma.productionBatchNew.findMany({
      where: {
        OR: [
          { status: { in: ['Lab Test In Progress', 'Completed'] } },
          ...(pendingDayBatchIds.length > 0 ? [{ id: { in: pendingDayBatchIds } }] : [])
        ],
        deletedAt: null
      },
      include: {
        product: { include: { unit: true } }
      },
      orderBy: { updatedAt: 'desc' }
    });

    const batchIds = batches.map(b => b.id);
    let extraMap = {};
    if (batchIds.length > 0) {
      const extraRows = await prisma.$queryRawUnsafe(
        `SELECT id, qc_status, quarantine_stock, mfd, shelf_life_days, lab_test_required 
         FROM "production_batches" 
         WHERE id = ANY($1::text[])`,
        batchIds
      );
      extraRows.forEach(r => { extraMap[r.id] = r; });
    }

    const pendingBatches = batches.filter(b => {
      if (pendingDaysByBatch[b.id] && pendingDaysByBatch[b.id].length > 0) {
        return true;
      }
      const extra = extraMap[b.id] || {};
      if (extra.qc_status === 'EXEMPT' || extra.qc_status === 'APPROVED' || extra.qc_status === 'REJECTED') {
        return false;
      }
      return true;
    }).map(b => ({
      ...b,
      extra: extraMap[b.id] || {},
      pendingDays: pendingDaysByBatch[b.id] || []
    }));

    res.json(pendingBatches);
  } catch (error) {
    next(error);
  }
});

// POST /api/production/qc-queue/:id/approve - Approve QC
router.post('/qc-queue/:id/approve', authenticateToken, roleMiddleware(['MAIN_MASTER', 'LAB_ASSISTANT']), async (req, res, next) => {
  try {
    const schema = z.object({
      expiryDate: z.string(),
      qcNotes: z.string().optional(),
      result: z.enum(['Pass', 'Fail', 'Partial Pass']),
      texture: z.string().min(1),
      taste: z.string().min(1),
      safety: z.string().min(1),
      appearance: z.string().min(1),
      weightPortion: z.string().min(1),
      customParams: z.record(z.any()).optional(),
      dayId: z.string().optional().nullable()
    });

    const data = schema.parse(req.body);
    const id = req.params.id;

    await prisma.$transaction(async (tx) => {
      const batch = await tx.productionBatchNew.findUnique({
        where: { id },
        include: { product: { include: { unit: true } } }
      });

      const pendingLots = await tx.$queryRawUnsafe(`
        SELECT * FROM finished_product_stock_lots
        WHERE batch_id = $1
          AND qc_status = 'PENDING'
          ${data.dayId ? 'AND day_id = $2::uuid' : ''}
        ORDER BY day_no ASC, created_at ASC;
      `, ...(data.dayId ? [id, data.dayId] : [id])).catch(() => []);

      if (!batch || (batch.status !== 'Completed' && batch.status !== 'Lab Test In Progress' && (!pendingLots || pendingLots.length === 0))) {
        throw new Error('Batch not found or not in QC testing queue');
      }

      const expDate = new Date(data.expiryDate);

      // Multi-day / Multi-product lot QC approval path
      if (pendingLots && pendingLots.length > 0) {
        const dayIdsTouched = [...new Set(pendingLots.map(l => l.day_id).filter(Boolean))];
        for (const lot of pendingLots) {
          const lotQty = Number(lot.initial_qty || lot.remaining_qty || 0);
          await tx.$executeRawUnsafe(`
            UPDATE finished_product_stock_lots
            SET qc_status = 'APPROVED', is_sellable = TRUE, expiry_date = $2, updated_at = CURRENT_TIMESTAMP
            WHERE id = $1::uuid;
          `, lot.id, expDate);

          if (lot.day_output_id) {
            await tx.$executeRawUnsafe(`
              UPDATE production_batch_day_outputs
              SET qc_status = 'APPROVED', pushed_to_sales = TRUE, updated_at = CURRENT_TIMESTAMP
              WHERE id = $1::uuid;
            `, lot.day_output_id).catch(() => {});
          }

          if (lotQty > 0 && lot.product_id) {
            await tx.finishedProduct.update({
              where: { id: lot.product_id },
              data: { currentStock: { increment: lotQty } }
            });
            await tx.productStockMovement.create({
              data: {
                productId: lot.product_id,
                batchId: id,
                type: 'production_in',
                quantity: lotQty,
                direction: 1,
                note: `QC Approved (Day ${lot.day_no || 1} | Batch: ${lot.product_batch_no} | Serial: ${lot.product_serial_no || '-'}). ${data.qcNotes || ''}`,
                createdBy: req.user.id
              }
            });
            await stockReservationService.allocateStockToWaitingOrders(lot.product_id, lotQty, batch.orderId, tx);
            await notificationService.checkProductStockAlerts(lot.product_id, tx);
          }
        }

        for (const dId of dayIdsTouched) {
          await tx.$executeRawUnsafe(`
            UPDATE production_batch_days
            SET qc_status = 'APPROVED', status = 'COMPLETED', pushed_to_sales = TRUE, updated_at = CURRENT_TIMESTAMP
            WHERE id = $1::uuid;
          `, dId).catch(() => {});
        }

        await syncParentBatchAggregate(tx, id);

        const remainingPending = await tx.$queryRawUnsafe(`
          SELECT COUNT(*)::int AS cnt FROM production_batch_days WHERE batch_id = $1 AND qc_status = 'PENDING';
        `, id).catch(() => [{ cnt: 0 }]);

        if (Number(remainingPending?.[0]?.cnt || 0) === 0 && batch.status !== 'Paused') {
          await tx.productionBatchNew.update({
            where: { id },
            data: { status: 'Completed', approvalStatus: 'QC_PASSED', expiryDate: expDate }
          });
          await tx.$executeRawUnsafe(
            `UPDATE "production_batches" SET qc_status = 'APPROVED', approval_status = 'QC_PASSED', quarantine_stock = 0 WHERE id = $1`,
            id
          );
        }
      } else {
        // Legacy single-product QC approval path (100% preserved)
        await tx.productionBatchNew.update({
          where: { id },
          data: {
            status: 'Completed',
            approvalStatus: 'QC_PASSED',
            expiryDate: expDate
          }
        });

        await tx.$executeRawUnsafe(
          `UPDATE "production_batches" SET qc_status = 'APPROVED', approval_status = 'QC_PASSED', quarantine_stock = 0 WHERE id = $1`,
          id
        );

        const stockQty = batch.actualOutput != null
          ? Number(batch.actualOutput)
          : (Number(batch.goodQuantity || 0) > 0 ? Number(batch.goodQuantity) : Number(batch.quantity || 0));
        await tx.productStockMovement.create({
          data: {
            productId: batch.productId,
            batchId: id,
            type: 'production_in',
            quantity: stockQty,
            direction: 1,
            note: `QC Approved. Released to stock. Notes: ${data.qcNotes || 'None'}`,
            createdBy: req.user.id
          }
        });

        await tx.finishedProduct.update({
          where: { id: batch.productId },
          data: { currentStock: { increment: stockQty } }
        });

        await stockReservationService.allocateStockToWaitingOrders(batch.productId, stockQty, batch.orderId, tx);
        await notificationService.checkProductStockAlerts(batch.productId, tx);
      }

      const qcParams = {
        texture: data.texture,
        taste: data.taste,
        safety: data.safety,
        appearance: data.appearance,
        weightPortion: data.weightPortion,
        customParams: data.customParams || {}
      };

      await tx.labProductionTestNew.create({
        data: {
          productionBatchId: id,
          expiryDate: expDate,
          qcNotes: data.qcNotes || null,
          result: data.result,
          action: 'approved',
          qcParams: qcParams,
          testedBy: req.user.id
        }
      });

      const stockQty = (pendingLots && pendingLots.length > 0)
        ? pendingLots.reduce((s, l) => s + Number(l.initial_qty || 0), 0)
        : (batch.actualOutput != null
            ? Number(batch.actualOutput)
            : (Number(batch.goodQuantity || 0) > 0 ? Number(batch.goodQuantity) : Number(batch.quantity || 0)));

      // 6. Fire SSE notification to Sales
      const formattedDate = expDate.toLocaleDateString('en-GB');
      const prodName = batch.product?.name || 'Batch Output';
      const prodUnit = batch.product?.unit?.abbreviation || 'pcs';
      await notificationService.createNotification({
        type: 'QC_APPROVED',
        recipient_roles: ['SALES_TEAM', 'MAIN_MASTER'],
        sender_role: req.user.role,
        sender_id: req.user.id,
        reference_type: 'PRODUCTION_BATCH',
        reference_id: id,
        message: `New stock available: ${prodName} — ${stockQty} ${prodUnit} — Expires ${formattedDate} — Batch ${batch.referenceNo}`,
        metadata: {
          batchId: id,
          productName: prodName,
          quantity: stockQty,
          expiryDate: data.expiryDate,
          referenceNo: batch.referenceNo
        }
      }, tx);

      // Write Audit Log
      const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || 'unknown';
      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'APPROVE_PRODUCTION_QC',
          tableName: 'production_batches',
          recordId: id,
          oldValue: { status: batch.status },
          newValue: { status: 'qc_passed', expiryDate: expDate, qcParams: qcParams },
          ip: clientIp
        }
      });
    }, {
      maxWait: 15000,
      timeout: 20000
    });

    clearProductionCache();
    res.json({ message: 'Production QC approved and released to stock' });
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
    res.status(500).json({ error: error.message });
  }
});

// POST /api/production/qc-queue/:id/reject - Reject QC
router.post('/qc-queue/:id/reject', authenticateToken, roleMiddleware(['MAIN_MASTER', 'LAB_ASSISTANT']), async (req, res, next) => {
  try {
    const schema = z.object({
      qcNotes: z.string().optional(),
      texture: z.string().optional(),
      taste: z.string().optional(),
      safety: z.string().optional(),
      appearance: z.string().optional(),
      weightPortion: z.string().optional(),
      customParams: z.record(z.any()).optional(),
      dayId: z.string().optional().nullable()
    });
    const data = schema.parse(req.body);
    const id = req.params.id;

    await prisma.$transaction(async (tx) => {
      const batch = await tx.productionBatchNew.findUnique({
        where: { id },
        include: { product: true }
      });

      const pendingLots = await tx.$queryRawUnsafe(`
        SELECT * FROM finished_product_stock_lots
        WHERE batch_id = $1 AND qc_status = 'PENDING' ${data.dayId ? 'AND day_id = $2::uuid' : ''};
      `, ...(data.dayId ? [id, data.dayId] : [id])).catch(() => []);

      if (!batch || (batch.status !== 'Completed' && batch.status !== 'Lab Test In Progress' && (!pendingLots || pendingLots.length === 0))) {
        throw new Error('Batch not found or not in QC testing queue');
      }

      if (pendingLots && pendingLots.length > 0) {
        await tx.$executeRawUnsafe(`
          UPDATE finished_product_stock_lots
          SET qc_status = 'REJECTED', is_sellable = FALSE, updated_at = CURRENT_TIMESTAMP
          WHERE batch_id = $1 AND qc_status = 'PENDING' ${data.dayId ? 'AND day_id = $2::uuid' : ''};
        `, ...(data.dayId ? [id, data.dayId] : [id]));

        await tx.$executeRawUnsafe(`
          UPDATE production_batch_day_outputs
          SET qc_status = 'REJECTED', pushed_to_sales = FALSE, updated_at = CURRENT_TIMESTAMP
          WHERE batch_id = $1 AND qc_status = 'PENDING' ${data.dayId ? 'AND day_id = $2::uuid' : ''};
        `, ...(data.dayId ? [id, data.dayId] : [id])).catch(() => {});

        await tx.$executeRawUnsafe(`
          UPDATE production_batch_days
          SET qc_status = 'REJECTED', status = 'QC_FAILED', pushed_to_sales = FALSE, updated_at = CURRENT_TIMESTAMP
          WHERE batch_id = $1 AND qc_status = 'PENDING' ${data.dayId ? 'AND id = $2::uuid' : ''};
        `, ...(data.dayId ? [id, data.dayId] : [id])).catch(() => {});

        await syncParentBatchAggregate(tx, id);
        if (batch.status !== 'Paused') {
          await tx.productionBatchNew.update({
            where: { id },
            data: { status: 'qc_failed' }
          });
          await tx.$executeRawUnsafe(
            `UPDATE "production_batches" SET qc_status = 'REJECTED', approval_status = 'QC_FAILED', quarantine_stock = 0 WHERE id = $1`,
            id
          );
        }
      } else {
        // 1. Legacy reject status
        await tx.productionBatchNew.update({
          where: { id },
          data: { status: 'qc_failed' }
        });

        // Update extended table columns
        await tx.$executeRawUnsafe(
          `UPDATE "production_batches" SET qc_status = 'REJECTED', approval_status = 'QC_FAILED', quarantine_stock = 0 WHERE id = $1`,
          id
        );
      }

      const qcParams = {
        texture: data.texture || 'Fail',
        taste: data.taste || 'Fail',
        safety: data.safety || 'Fail',
        appearance: data.appearance || 'Fail',
        weightPortion: data.weightPortion || 'Fail',
        customParams: data.customParams || {}
      };

      // 2. Insert test log
      await tx.labProductionTestNew.create({
        data: {
          productionBatchId: id,
          expiryDate: new Date(), // dummy
          qcNotes: data.qcNotes || null,
          result: 'Fail',
          action: 'rejected',
          qcParams: qcParams,
          testedBy: req.user.id
        }
      });

      // 3. Fire critical notification
      const prodName = batch.product?.name || 'Batch Output';
      await notificationService.createNotification({
        type: 'QC_FAILED',
        recipient_roles: ['MAIN_MASTER', 'SUPERVISOR'],
        sender_role: req.user.role,
        sender_id: req.user.id,
        reference_type: 'PRODUCTION_BATCH',
        reference_id: id,
        message: `ALERT: Batch #${batch.referenceNo} for ${prodName} has FAILED Quality QC check. Investigation required.`,
        metadata: {
          batchId: id,
          referenceNo: batch.referenceNo,
          productName: prodName
        }
      }, tx);

      // Write Audit Log
      const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || 'unknown';
      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'REJECT_PRODUCTION_QC',
          tableName: 'production_batches',
          recordId: id,
          oldValue: { status: batch.status },
          newValue: { status: 'qc_failed', qcParams: qcParams },
          ip: clientIp
        }
      });
    });

    clearProductionCache();
    res.json({ message: 'Production batch QC rejected' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// GET /api/production/loss - List loss reports
router.get('/loss', authenticateToken, async (req, res, next) => {
  try {
    const losses = await prisma.productionLoss.findMany({
      include: {
        batch: { include: { product: true } },
        responsiblePerson: { select: { name: true } },
        lossProducts: { include: { product: true } },
        lossMaterials: { include: { rawMaterial: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const formatted = losses.map(loss => {
      const totalCost = Number(loss.batch.totalCost || 0);
      const lossPercent = totalCost > 0 ? ((Number(loss.totalLoss) / totalCost) * 100).toFixed(2) : '0.00';

      const pCount = loss.lossProducts.length;
      const mCount = loss.lossMaterials.length;

      return {
        id: loss.id,
        referenceNo: loss.batch.referenceNo,
        productName: loss.batch.product.name,
        totalLoss: Number(loss.totalLoss),
        summary: `${pCount} products, ${mCount} materials`,
        lossPercent: `${lossPercent}%`,
        date: loss.date,
        responsiblePerson: loss.responsiblePerson.name
      };
    });

    res.json(formatted);
  } catch (error) {
    next(error);
  }
});

// POST /api/production/loss - Create Loss Report
router.post('/loss', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const schema = z.object({
      date: z.string(),
      responsiblePersonId: z.string().uuid(),
      productionBatchId: z.string().uuid(),
      productLoss: z.array(z.object({
        productId: z.string().uuid(),
        productionQty: z.coerce.number().positive(),
        lossQty: z.coerce.number().positive(),
        lossAmount: z.coerce.number().positive()
      })),
      rawMaterialLoss: z.array(z.object({
        rmId: z.string().uuid(),
        productionQty: z.coerce.number().positive(),
        lossQty: z.coerce.number().positive(),
        lossAmount: z.coerce.number().positive()
      })),
      note: z.string().optional()
    });

    const data = schema.parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      const batch = await tx.productionBatchNew.findUnique({
        where: { id: data.productionBatchId },
        include: { product: true }
      });

      if (!batch) {
        throw new Error('Batch not found');
      }

      const totalLoss = data.productLoss.reduce((sum, p) => sum + Number(p.lossAmount), 0) +
                        data.rawMaterialLoss.reduce((sum, m) => sum + Number(m.lossAmount), 0);

      // 1. Create loss record
      const lossRecord = await tx.productionLoss.create({
        data: {
          date: new Date(data.date),
          responsiblePersonId: data.responsiblePersonId,
          productionBatchId: data.productionBatchId,
          totalLoss,
          note: data.note || null,
          createdBy: req.user.id
        }
      });

      // 2. Create products loss
      if (data.productLoss.length > 0) {
        await tx.productionLossProduct.createMany({
          data: data.productLoss.map(p => ({
            lossId: lossRecord.id,
            productId: p.productId,
            productionQty: p.productionQty,
            lossQty: p.lossQty,
            lossAmount: p.lossAmount
          }))
        });
      }

      // 3. Create materials loss
      if (data.rawMaterialLoss.length > 0) {
        await tx.productionLossMaterial.createMany({
          data: data.rawMaterialLoss.map(m => ({
            lossId: lossRecord.id,
            rmId: m.rmId,
            productionQty: m.productionQty,
            lossQty: m.lossQty,
            lossAmount: m.lossAmount
          }))
        });
      }

      // 4. Update batch actual quantities
      const totalLossQty = data.productLoss.reduce((sum, p) => sum + Number(p.lossQty), 0);
      const newPartiallyDoneQty = Math.max(0, Number(batch.partiallyDoneQty) + Number(batch.quantity) - totalLossQty);
      const newRemainingQty = Math.max(0, Number(batch.quantity) - newPartiallyDoneQty);

      await tx.productionBatchNew.update({
        where: { id: batch.id },
        data: {
          partiallyDoneQty: newPartiallyDoneQty,
          remainingQty: newRemainingQty
        }
      });

      // 5. Fire notification
      const userPerson = await tx.user.findUnique({ where: { id: data.responsiblePersonId } });
      const personName = userPerson ? userPerson.name : 'Unknown';
      const formattedDate = new Date(data.date).toLocaleDateString('en-GB');

      await notificationService.createNotification({
        type: 'PRODUCTION_LOSS',
        recipient_roles: ['MAIN_MASTER', 'SUPERVISOR'],
        sender_role: req.user.role,
        sender_id: req.user.id,
        reference_type: 'PRODUCTION_LOSS',
        reference_id: lossRecord.id,
        message: `Production loss recorded for Batch ${batch.referenceNo}: $${totalLoss.toFixed(2)} loss on ${formattedDate} by ${personName}.`,
        metadata: {
          batchId: batch.id,
          referenceNo: batch.referenceNo,
          totalLoss,
          date: data.date,
          personName
        }
      }, tx);

      return lossRecord;
    });

    res.status(201).json(result);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
    res.status(500).json({ error: error.message });
  }
});

// GET /api/production/loss/:id - Get single loss report
router.get('/loss/:id', authenticateToken, async (req, res, next) => {
  try {
    const id = req.params.id;
    const loss = await prisma.productionLoss.findUnique({
      where: { id },
      include: {
        batch: { include: { product: true } },
        responsiblePerson: { select: { id: true, name: true } },
        lossProducts: { include: { product: true } },
        lossMaterials: { include: { rawMaterial: true } }
      }
    });

    if (!loss) {
      return res.status(404).json({ error: 'Production loss report not found' });
    }

    res.json(loss);
  } catch (error) {
    next(error);
  }
});

// PUT /api/production/loss/:id - Update production loss report
router.put('/loss/:id', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const id = req.params.id;
    const schema = z.object({
      date: z.string(),
      responsiblePersonId: z.string().uuid(),
      productionBatchId: z.string().uuid(),
      productLoss: z.array(z.object({
        productId: z.string().uuid(),
        productionQty: z.coerce.number().positive(),
        lossQty: z.coerce.number().positive(),
        lossAmount: z.coerce.number().positive()
      })),
      rawMaterialLoss: z.array(z.object({
        rmId: z.string().uuid(),
        productionQty: z.coerce.number().positive(),
        lossQty: z.coerce.number().positive(),
        lossAmount: z.coerce.number().positive()
      })),
      note: z.string().optional()
    });

    const data = schema.parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.productionLoss.findUnique({
        where: { id },
        include: {
          lossProducts: true,
          lossMaterials: true,
          batch: true
        }
      });

      if (!existing) {
        throw new Error('Loss report not found');
      }

      // Revert old batch quantities first
      const oldLossQty = existing.lossProducts.reduce((sum, p) => sum + Number(p.lossQty), 0);
      const revertedPartiallyDoneQty = Math.max(0, Number(existing.batch.partiallyDoneQty) - Number(existing.batch.quantity) + oldLossQty);

      // Fetch batch (could be a new batch selected)
      const batch = await tx.productionBatchNew.findUnique({
        where: { id: data.productionBatchId }
      });
      if (!batch) {
        throw new Error('Target batch not found');
      }

      // If batch is the same, revert it on the object
      let currentPartiallyDoneQty = Number(batch.partiallyDoneQty);
      if (existing.productionBatchId === data.productionBatchId) {
        currentPartiallyDoneQty = revertedPartiallyDoneQty;
      } else {
        // If batch changed, update the old batch to reverted quantities
        await tx.productionBatchNew.update({
          where: { id: existing.productionBatchId },
          data: {
            partiallyDoneQty: revertedPartiallyDoneQty,
            remainingQty: Math.max(0, Number(existing.batch.quantity) - revertedPartiallyDoneQty)
          }
        });
      }

      const totalLoss = data.productLoss.reduce((sum, p) => sum + Number(p.lossAmount), 0) +
                        data.rawMaterialLoss.reduce((sum, m) => sum + Number(m.lossAmount), 0);

      // Update main record
      const updatedLoss = await tx.productionLoss.update({
        where: { id },
        data: {
          date: new Date(data.date),
          responsiblePersonId: data.responsiblePersonId,
          productionBatchId: data.productionBatchId,
          totalLoss,
          note: data.note || null
        }
      });

      // Recreate product loss records
      await tx.productionLossProduct.deleteMany({ where: { lossId: id } });
      if (data.productLoss.length > 0) {
        await tx.productionLossProduct.createMany({
          data: data.productLoss.map(p => ({
            lossId: id,
            productId: p.productId,
            productionQty: p.productionQty,
            lossQty: p.lossQty,
            lossAmount: p.lossAmount
          }))
        });
      }

      // Recreate raw material loss records
      await tx.productionLossMaterial.deleteMany({ where: { lossId: id } });
      if (data.rawMaterialLoss.length > 0) {
        await tx.productionLossMaterial.createMany({
          data: data.rawMaterialLoss.map(m => ({
            lossId: id,
            rmId: m.rmId,
            productionQty: m.productionQty,
            lossQty: m.lossQty,
            lossAmount: m.lossAmount
          }))
        });
      }

      // Calculate and update target batch quantities
      const newLossQty = data.productLoss.reduce((sum, p) => sum + Number(p.lossQty), 0);
      const newPartiallyDoneQty = Math.max(0, currentPartiallyDoneQty + Number(batch.quantity) - newLossQty);
      const newRemainingQty = Math.max(0, Number(batch.quantity) - newPartiallyDoneQty);

      await tx.productionBatchNew.update({
        where: { id: batch.id },
        data: {
          partiallyDoneQty: newPartiallyDoneQty,
          remainingQty: newRemainingQty
        }
      });

      return updatedLoss;
    });

    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
    res.status(400).json({ error: error.message });
  }
});

// DELETE /api/production/loss/:id - Delete production loss report
router.delete('/loss/:id', authenticateToken, roleMiddleware(['MAIN_MASTER']), async (req, res, next) => {
  try {
    const id = req.params.id;

    await prisma.$transaction(async (tx) => {
      const existing = await tx.productionLoss.findUnique({
        where: { id },
        include: {
          lossProducts: true,
          lossMaterials: true,
          batch: true
        }
      });

      if (!existing) {
        throw new Error('Loss report not found');
      }

      // Revert batch quantities
      const totalLossQty = existing.lossProducts.reduce((sum, p) => sum + Number(p.lossQty), 0);
      const restoredPartiallyDoneQty = Math.max(0, Number(existing.batch.partiallyDoneQty) - Number(existing.batch.quantity) + totalLossQty);
      const restoredRemainingQty = Math.max(0, Number(existing.batch.quantity) - restoredPartiallyDoneQty);

      await tx.productionBatchNew.update({
        where: { id: existing.productionBatchId },
        data: {
          partiallyDoneQty: restoredPartiallyDoneQty,
          remainingQty: restoredRemainingQty
        }
      });

      // Delete relation records first
      await tx.productionLossProduct.deleteMany({
        where: { lossId: id }
      });

      await tx.productionLossMaterial.deleteMany({
        where: { lossId: id }
      });

      // Delete main record
      await tx.productionLoss.delete({
        where: { id }
      });
    });

    res.json({ message: 'Production loss report deleted and batch quantities restored' });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// GET /api/production - List all batches with pagination and filters
router.get('/', authenticateToken, async (req, res, next) => {
  try {
    const { status, productionType, startDate, endDate, search, page = 1, limit = 10 } = req.query;

    const whereClause = { deletedAt: null };

    if (status) {
      whereClause.status = status;
    }
    if (productionType) {
      whereClause.productionType = productionType;
    }
    if (startDate || endDate) {
      whereClause.startDate = {};
      if (startDate) {
        whereClause.startDate.gte = new Date(startDate);
      }
      if (endDate) {
        whereClause.startDate.lte = new Date(endDate);
      }
    }

    const pageNum = parseInt(page, 10);
    const limitNum = parseInt(limit, 10);
    const skip = (pageNum - 1) * limitNum;
    const searchTerm = search && String(search).trim() ? String(search).trim() : '';

    const batchInclude = {
      product: { include: { unit: true, category: true } },
      currentStage: true
    };

    let batches;
    let total;

    if (searchTerm) {
      const [exactMatches, recentMatches] = await Promise.all([
        prisma.productionBatchNew.findMany({
          where: {
            ...whereClause,
            OR: [
              { referenceNo: { contains: searchTerm, mode: 'insensitive' } },
              { product: { name: { contains: searchTerm, mode: 'insensitive' } } }
            ]
          },
          include: batchInclude,
          orderBy: { createdAt: 'desc' },
          take: 200
        }),
        prisma.productionBatchNew.findMany({
          where: whereClause,
          include: batchInclude,
          orderBy: { createdAt: 'desc' },
          take: 500
        })
      ]);

      const seen = new Set();
      const merged = [];
      for (const b of [...exactMatches, ...recentMatches]) {
        if (b && !seen.has(b.id)) {
          seen.add(b.id);
          merged.push(b);
        }
      }

      const fuzzyBatches = filterAndRankFuzzy(merged, searchTerm, (b) => [
        b.referenceNo,
        b.batchNo,
        b.product?.name,
        b.product?.code,
        b.status
      ]);
      total = fuzzyBatches.length;
      batches = fuzzyBatches.slice(skip, skip + limitNum);
    } else {
      [batches, total] = await prisma.$transaction([
        prisma.productionBatchNew.findMany({
          where: whereClause,
          include: batchInclude,
          orderBy: { createdAt: 'desc' },
          skip,
          take: limitNum
        }),
        prisma.productionBatchNew.count({ where: whereClause })
      ]);
    }

    res.json({
      batches,
      total,
      page: pageNum,
      limit: limitNum,
      pages: Math.ceil(total / limitNum)
    });
  } catch (error) {
    next(error);
  }
});

const baseMasterController = require('./baseMaster.controller');
const productionTemplateController = require('./productionTemplate.controller');
const liveRateController = require('./liveRate.controller');
const productionBatchRedesignController = require('./productionBatchRedesign.controller');
const iceCreamMouldController = require('./iceCreamMould.controller');
const standardProductionController = require('./standardProduction.controller');

// ── Standard Production Batches Module (/api/production/standard) ──
router.get('/standard/moulds', authenticateToken, (req, res, next) => standardProductionController.getMoulds(req, res, next));
router.get('/standard/raw-materials-catalog', authenticateToken, (req, res, next) => standardProductionController.getRawMaterialsCatalog(req, res, next));
router.get('/standard/products-catalog', authenticateToken, (req, res, next) => standardProductionController.getProductsCatalog(req, res, next));
router.get('/standard/serial-preview', authenticateToken, (req, res, next) => standardProductionController.getSerialPreview(req, res, next));
router.post('/standard', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.createDraft(req, res, next));
router.put('/standard/:id/draft', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.updateDraft(req, res, next));
router.post('/standard/:id/start', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.startProduction(req, res, next));
router.put('/standard/:id/process', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.processFloorExecution(req, res, next));
router.put('/standard/:id/allocations', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.saveAllocations(req, res, next));
router.put('/standard/:id/stages', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.updateStages(req, res, next));
router.post('/standard/:id/complete', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.completeProduction(req, res, next));
router.post('/standard/:id/complete-day', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.completeDay(req, res, next));
router.post('/standard/:id/days/start-next', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.startNextDay(req, res, next));
router.put('/standard/:id/days/:dayId/costs', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.updateDayCosts(req, res, next));
router.put('/standard/:id/days/:dayId/update', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.updateDayFull(req, res, next));
router.put('/standard/:id/days/:dayId/meta', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.updateDayMeta(req, res, next));
router.post('/standard/:id/reopen', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.reopenProduction(req, res, next));
router.post('/standard/:id/pause', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.pauseProduction(req, res, next));
router.post('/standard/:id/resume', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => standardProductionController.resumeProduction(req, res, next));
router.get('/standard/:id/rm-sync-check', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT']), async (req, res, next) => {
  try {
    const result = await reconcileProductionBatchRmSync(prisma, req.params.id);
    return res.json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ message: err.message });
    return next(err);
  }
});
router.patch('/standard/:id/rm-usage', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const schema = z.object({
      dayNo: z.number().int().positive().optional(),
      dayOutputId: z.string().optional().nullable(),
      allocationId: z.string().optional().nullable(),
      rmIdOrCode: z.string().min(1),
      newQty: z.number().positive(),
      unitMode: z.enum(['ALT', 'BASE']).optional(),
    });
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ message: 'Invalid RM usage update payload', errors: parsed.error.flatten() });
    }
    const result = await syncProductionBatchRmUsageAtomic(prisma, {
      batchIdOrRef: req.params.id,
      ...parsed.data,
    });
    clearProductionCache();
    return res.json(result);
  } catch (err) {
    if (err.statusCode) return res.status(err.statusCode).json({ message: err.message });
    return next(err);
  }
});
router.get('/standard/:id', authenticateToken, (req, res, next) => standardProductionController.getBatchDetails(req, res, next));
router.delete('/standard/:id', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), (req, res, next) => standardProductionController.deleteBatch(req, res, next));

// ── Ice Cream Moulds Master Routes ──
router.get('/moulds', authenticateToken, (req, res, next) => iceCreamMouldController.getMoulds(req, res, next));
router.get('/moulds/categories', authenticateToken, (req, res, next) => iceCreamMouldController.getCategories(req, res, next));
router.post('/moulds', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), (req, res, next) => iceCreamMouldController.createMould(req, res, next));
router.put('/moulds/:id', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), (req, res, next) => iceCreamMouldController.updateMould(req, res, next));

// ── Base Master Routes ──
router.get('/bases', authenticateToken, (req, res, next) => baseMasterController.getAll(req, res, next));
router.get('/bases/:id', authenticateToken, (req, res, next) => baseMasterController.getById(req, res, next));
router.post('/bases', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), (req, res, next) => baseMasterController.create(req, res, next));
router.put('/bases/:id', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), (req, res, next) => baseMasterController.update(req, res, next));
router.delete('/bases/:id', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), (req, res, next) => baseMasterController.delete(req, res, next));

// ── Production Template Routes ──
router.get('/templates', authenticateToken, (req, res, next) => productionTemplateController.getAll(req, res, next));
router.get('/templates/:id', authenticateToken, (req, res, next) => productionTemplateController.getById(req, res, next));
router.post('/templates', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), (req, res, next) => productionTemplateController.create(req, res, next));
router.put('/templates/:id', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), (req, res, next) => productionTemplateController.update(req, res, next));
router.post('/templates/:id/duplicate', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), (req, res, next) => productionTemplateController.duplicate(req, res, next));
router.delete('/templates/:id', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), (req, res, next) => productionTemplateController.delete(req, res, next));

// ── Live PO Rate Route ──
router.get('/live-rate', authenticateToken, (req, res, next) => liveRateController.getLiveRate(req, res, next));

// ── Redesigned Production Batch Endpoints (Standard, Order-Based, Stock-Update) ──
router.get('/batches-redesign', authenticateToken, (req, res, next) => productionBatchRedesignController.getBatches(req, res, next));
router.get('/batches-redesign/analyze/:batchNo', authenticateToken, (req, res, next) => productionBatchRedesignController.analyzeBatch(req, res, next));
router.get('/batches-redesign/:id', authenticateToken, (req, res, next) => productionBatchRedesignController.getBatchById(req, res, next));
router.post('/batches-redesign', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => productionBatchRedesignController.createBatch(req, res, next));
router.put('/batches-redesign/:id', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => productionBatchRedesignController.updateBatch(req, res, next));
router.patch('/batches-redesign/:id/status', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => productionBatchRedesignController.updateStatus(req, res, next));
router.patch('/batches-redesign/:id/floor-execution', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => productionBatchRedesignController.updateFloorExecution(req, res, next));
router.post('/batches-redesign/:id/complete', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => productionBatchRedesignController.completeBatch(req, res, next));
router.get('/batches-redesign/:id/label', authenticateToken, (req, res, next) => productionBatchRedesignController.getBatchLabel(req, res, next));
router.get('/traceability/:batchNo', authenticateToken, (req, res, next) => productionBatchRedesignController.getBatchTraceability(req, res, next));
router.get('/batch-number/preview', authenticateToken, (req, res, next) => productionBatchRedesignController.previewBatchNumber(req, res, next));
router.get('/batch-number/settings', authenticateToken, (req, res, next) => productionBatchRedesignController.getBatchSettings(req, res, next));
router.post('/batch-number/settings', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), (req, res, next) => productionBatchRedesignController.updateBatchSettings(req, res, next));

// ─────────────────────── Production Base Templates & Dynamic Recipes ───────────────────────

// GET /api/production/base-templates - Fetch subcategory base recipe templates
router.get('/base-templates', authenticateToken, async (req, res, next) => {
  try {
    const { subcategoryId } = req.query;
    const where = subcategoryId ? { subcategoryId } : {};
    const templates = await prisma.productBaseTemplate.findMany({
      where,
      include: {
        items: {
          include: { rawMaterial: true },
          orderBy: { seqNo: 'asc' }
        },
        subcategory: true
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json(templates);
  } catch (err) {
    next(err);
  }
});

// POST /api/production/base-templates - Create subcategory base template
router.post('/base-templates', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(1),
      subcategoryId: z.string().uuid(),
      series: z.string().optional(),
      itemCodePrefix: z.string().optional(),
      groupName: z.string().optional(),
      wastagePercent: z.coerce.number().optional().default(6.0),
      overheadPercent: z.coerce.number().optional().default(10.0),
      sopSteps: z.any().optional(),
      items: z.array(z.object({
        seqNo: z.number().int().optional(),
        rmId: z.string().uuid(),
        categoryType: z.string().optional(),
        defaultQty: z.coerce.number().positive(),
        uom: z.string(),
        estimatedRate: z.coerce.number().optional().default(0),
        isOverhead: z.boolean().optional().default(false)
      })).optional()
    });

    const data = schema.parse(req.body);
    const template = await prisma.$transaction(async (tx) => {
      const created = await tx.productBaseTemplate.create({
        data: {
          name: data.name,
          subcategoryId: data.subcategoryId,
          series: data.series || null,
          itemCodePrefix: data.itemCodePrefix || null,
          groupName: data.groupName || null,
          wastagePercent: data.wastagePercent,
          overheadPercent: data.overheadPercent,
          sopSteps: data.sopSteps || null
        }
      });

      if (data.items && data.items.length > 0) {
        for (let i = 0; i < data.items.length; i++) {
          const item = data.items[i];
          await tx.productBaseTemplateItem.create({
            data: {
              templateId: created.id,
              seqNo: item.seqNo !== undefined ? item.seqNo : (i + 1),
              rmId: item.rmId,
              categoryType: item.categoryType || 'Key Raw Material',
              defaultQty: item.defaultQty,
              uom: item.uom,
              estimatedRate: item.estimatedRate,
              isOverhead: item.isOverhead
            }
          });
        }
      }

      return tx.productBaseTemplate.findUnique({
        where: { id: created.id },
        include: { items: { include: { rawMaterial: true } } }
      });
    });

    res.status(201).json(template);
  } catch (err) {
    if (err instanceof z.ZodError) return res.status(400).json({ error: err.errors });
    next(err);
  }
});

// Comprehensive helper to fetch all purchase & warehouse inventory batches for a raw material
const getBatchesForRawMaterial = async (rmId) => {
  try {
    let rm = await prisma.rawMaterial.findFirst({
      where: {
        OR: [
          { id: rmId },
          { code: rmId }
        ]
      },
      include: { category: true }
    });

    const orConditions = [{ rawMaterialId: rmId }];
    if (rm) {
      orConditions.push({ rawMaterialId: rm.id });
      if (rm.code) orConditions.push({ rawMaterialId: rm.code });
      if (rm.name) orConditions.push({ rawMaterialName: rm.name });
    }

    const batches = await prisma.inventoryBatch.findMany({
      where: {
        OR: orConditions,
        netQty: { gt: 0.0001 },
        status: { notIn: ['DEPLETED', 'EXHAUSTED', 'CONSUMED', 'WASTED'] }
      },
      include: {
        grn: {
          include: {
            items: true,
            po: {
              include: { supplier: true }
            }
          }
        },
        po: {
          include: { supplier: true }
        },
        uom: true
      },
      orderBy: [
        { expiryDate: 'asc' },
        { createdAt: 'asc' }
      ]
    });

    const grnOrConditions = [{ rmId: rmId }];
    if (rm) {
      grnOrConditions.push({ rmId: rm.id });
      if (rm.code) grnOrConditions.push({ rmId: rm.code });
      if (rm.name) grnOrConditions.push({ rmName: rm.name });
    }

    const grnItems = await prisma.gRNReceiveItem.findMany({
      where: {
        OR: grnOrConditions,
        actualReceivedQty: { gt: 0 }
      },
      include: {
        grn: {
          include: {
            po: {
              include: { supplier: true }
            },
            items: true
          }
        }
      },
      orderBy: [
        { expiryDate: 'asc' },
        { createdAt: 'asc' }
      ]
    });

    const formatted = [];
    const seenBatchNumbers = new Set();
    const seenGrnIds = new Set();
    const seenGrnRefs = new Set();

    // Pre-populate seen trackers with all historical InventoryBatch records (including depleted ones)
    // to strictly prevent ghost resurrecting of already-consumed GRN inward receipts
    const allHistoricalBatches = await prisma.inventoryBatch.findMany({
      where: { OR: orConditions },
      select: {
        id: true,
        batchNumber: true,
        grnId: true,
        poId: true,
        grn: { select: { id: true, referenceNo: true } }
      }
    });

    for (const hb of allHistoricalBatches) {
      if (hb.batchNumber) seenBatchNumbers.add(hb.batchNumber);
      if (hb.grnId) seenGrnIds.add(hb.grnId);
      if (hb.grn?.id) seenGrnIds.add(hb.grn.id);
      if (hb.grn?.referenceNo) seenGrnRefs.add(hb.grn.referenceNo);
    }

    // Clean Raw Material name for standardized Our Batch auto-generation
    const rawClean = (rm?.name || rm?.code || 'RM')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 24);

    // 1. Batches from InventoryBatch (canonical live warehouse stock)
    for (const b of batches) {
      const grnItem = b.grn?.items?.find(it => 
        (it.batchNumber && it.batchNumber === b.batchNumber) || 
        it.rmId === rmId || 
        (rm && (it.rmId === rm.id || it.rmId === rm.code))
      );

      const grnRef = b.grn?.referenceNo || (b.grnId ? `GRN-${b.grnId}` : 'GRN-DIRECT');
      const grnSeq = (grnRef.replace(/[^0-9]/g, '') || '001').padStart(3, '0');

      // Auto-generate or preserve descriptive internal Our Batch
      let ourBatchNo = b.batchNumber;
      if (!ourBatchNo || ourBatchNo.startsWith('GRN-GRN-') || ourBatchNo.startsWith('wh-')) {
        ourBatchNo = `BATCH-${rawClean}-${grnSeq}`;
      }

      if (!formatted.some(f => f.id === b.id || f.internalBatchNo === ourBatchNo)) {
        seenBatchNumbers.add(ourBatchNo);
        if (b.batchNumber) seenBatchNumbers.add(b.batchNumber);
        if (b.grnId) seenGrnIds.add(b.grnId);
        if (b.grn?.id) seenGrnIds.add(b.grn.id);
        if (b.grn?.referenceNo) seenGrnRefs.add(b.grn.referenceNo);

        const supplierMfgBatch = b.mfgBatchNo || grnItem?.mfgBatchNo || b.po?.mfgBatchNo || 'BATCH-01';
        const batchQty = grnItem?.batchQuantity ? Number(grnItem.batchQuantity) : 1;
        const weightVal = b.weight || grnItem?.weight || b.po?.weight || '25 kg / 50';
        const mfgDate = b.mfgDate || grnItem?.mfgDate || b.createdAt;
        const expiryDate = b.expiryDate || grnItem?.expiryDate || new Date(new Date(mfgDate).getTime() + 180 * 24 * 60 * 60 * 1000);
        const poRef = b.po?.referenceNo || b.po?.poNumber || b.grn?.po?.referenceNo || b.grn?.po?.poNumber || 'PO-GRN';
        const suppName = b.po?.supplier?.name || b.grn?.po?.supplier?.name || 'SUP-LOT-DIRECT';
        const avail = Number(b.netQty || 0);

        const defaultRate = Number(b.costPerUnit || rm?.ratePerUnit || 54);
        formatted.push({
          id: b.id,
          internalBatchNo: ourBatchNo,
          supplierBatchNo: supplierMfgBatch,
          mfgBatchNo: supplierMfgBatch,
          batchQty: batchQty,
          weight: weightVal,
          mfgDate: mfgDate,
          expiryDate: expiryDate,
          netQty: avail,
          availableQty: avail,
          storageLocation: b.storageLocation || 'Main Godown',
          grnNumber: grnRef,
          grnRef: grnRef,
          poNumber: poRef,
          poReferenceNo: poRef,
          supplierName: suppName,
          unitCost: defaultRate,
          unitRate: defaultRate,
          rate: defaultRate,
          isManualOverride: Boolean(b.isManualOverride || (b.batchNumber && b.batchNumber.toLowerCase().includes('override'))),
          source: (b.isManualOverride || (b.batchNumber && b.batchNumber.toLowerCase().includes('override'))) ? 'MANUAL_OVERRIDE' : 'PURCHASE_GRN'
        });
      }
    }

    // 2. Batches from GRNReceiveItems ONLY IF warehouse has positive stock AND GRN was never inwarded into InventoryBatch
    const liveStockNum = Number(rm?.currentStock || 0);
    if (liveStockNum > 0.0001) {
      for (const gi of grnItems) {
        const grnRef = gi.grn?.referenceNo || 'GRN-DIRECT';
        const grnSeq = (grnRef.replace(/[^0-9]/g, '') || '001').padStart(3, '0');

        // Skip if this GRN was already represented in InventoryBatch
        if (
          (gi.grnId && seenGrnIds.has(gi.grnId)) ||
          (gi.grn?.id && seenGrnIds.has(gi.grn.id)) ||
          (gi.grn?.referenceNo && seenGrnRefs.has(gi.grn.referenceNo)) ||
          (gi.batchNumber && seenBatchNumbers.has(gi.batchNumber))
        ) {
          continue;
        }

        let ourBatchNo = gi.batchNumber;
        if (!ourBatchNo || ourBatchNo.startsWith('GRN-GRN-') || ourBatchNo.startsWith('GRN-')) {
          ourBatchNo = `BATCH-${rawClean}-${grnSeq}`;
        }

        if (!formatted.some(f => f.id === gi.id || f.internalBatchNo === ourBatchNo) && !seenBatchNumbers.has(ourBatchNo)) {
          seenBatchNumbers.add(ourBatchNo);
          if (gi.batchNumber) seenBatchNumbers.add(gi.batchNumber);
          if (gi.grnId) seenGrnIds.add(gi.grnId);
          if (gi.grn?.referenceNo) seenGrnRefs.add(gi.grn.referenceNo);

          const supplierMfgBatch = gi.mfgBatchNo || gi.grn?.po?.mfgBatchNo || 'BATCH-01';
          const batchQty = gi.batchQuantity ? Number(gi.batchQuantity) : 1;
          const weightVal = gi.weight || '25 kg / 50';
          const mfgDate = gi.mfgDate || gi.createdAt || new Date();
          const expiryDate = gi.expiryDate || new Date(new Date(mfgDate).getTime() + 180 * 24 * 60 * 60 * 1000);
          const poRef = gi.grn?.po?.referenceNo || gi.grn?.po?.poNumber || 'PO-GRN';
          const suppName = gi.grn?.po?.supplier?.name || 'SUP-LOT-DIRECT';
          const avail = Math.min(Number(gi.actualReceivedQty || 0), liveStockNum);
          const grnRate = Number(gi.unitPrice || gi.rate || rm?.ratePerUnit || 54);

          formatted.push({
            id: gi.id,
            internalBatchNo: ourBatchNo,
            supplierBatchNo: supplierMfgBatch,
            mfgBatchNo: supplierMfgBatch,
            batchQty: batchQty,
            weight: weightVal,
            mfgDate: mfgDate,
            expiryDate: expiryDate,
            netQty: avail,
            availableQty: avail,
            storageLocation: 'Central Receiving Store',
            grnNumber: grnRef,
            grnRef: grnRef,
            poNumber: poRef,
            poReferenceNo: poRef,
            supplierName: suppName,
            unitCost: grnRate,
            unitRate: grnRate,
            rate: grnRate,
            source: 'PURCHASE_GRN'
          });
        }
      }
    }

    // 3. Fallback: Synthesize active warehouse lot for material if positive inventory exists in DB or stock ledger
    if (formatted.length === 0) {
      let stock = Number(rm?.currentStock || 0);
      let contributingPOs = [];
      let masterRate = Number(rm?.ratePerUnit || 54);

      if (stock <= 0.0001) {
        try {
          const { computeRmStockCore } = require('../rawmaterial/rawmaterial.controller');
          const stockRes = await computeRmStockCore({ period: 'all' });
          const matched = stockRes?.materials?.find(m => m.id === rm?.id || m.code === rm?.code || m.code === rmId);
          if (matched && Number(matched.availableStock || matched.currentStock || 0) > 0.0001) {
            stock = Number(matched.availableStock || matched.currentStock || 0);
            contributingPOs = matched.contributingPOs || [];
            if (matched.ratePerUnit || matched.rateWithTax) {
              masterRate = Number(matched.ratePerUnit || matched.rateWithTax);
            }
          }
        } catch (_) {}
      }

      if (stock > 0.0001) {
        if (contributingPOs.length > 0) {
          contributingPOs.forEach((cpo, idx) => {
            const alloc = Number(cpo.allocatedQty || stock);
            if (alloc > 0.0001) {
              const fallbackLotRate = Number(cpo.unitPriceWithGst || cpo.unitPrice || masterRate);
              formatted.push({
                id: cpo.poId || `wh-${rm?.id || rmId}-${idx}`,
                internalBatchNo: cpo.poRef || `BATCH-${rawClean}-${String(idx + 1).padStart(3, '0')}`,
                supplierBatchNo: 'BATCH-01',
                mfgBatchNo: 'BATCH-01',
                batchQty: 1,
                weight: '25 kg / 50',
                mfgDate: cpo.poDate || rm?.createdAt || new Date(),
                expiryDate: new Date(new Date(cpo.poDate || rm?.createdAt || new Date()).getTime() + 365 * 24 * 60 * 60 * 1000),
                netQty: alloc,
                availableQty: alloc,
                storageLocation: 'Primary Godown',
                grnNumber: cpo.poRef || 'GRN-PO',
                grnRef: cpo.poRef || 'GRN-PO',
                poNumber: cpo.poRef || 'PO-LOT',
                poReferenceNo: cpo.poRef || 'PO-LOT',
                supplierName: cpo.supplierName || 'SUP-LOT-DIRECT',
                unitCost: fallbackLotRate,
                unitRate: fallbackLotRate,
                rate: fallbackLotRate,
                rateWithoutTax: Number(cpo.unitPrice || fallbackLotRate),
                rateWithTax: fallbackLotRate,
                gstPercentage: Number(cpo.gstPercentage || 0),
                gstApplicable: Boolean(cpo.gstApplicable),
                source: 'PURCHASE_GRN'
              });
            }
          });
        } else {
          const mDate = rm?.createdAt || new Date();
          const expDate = new Date(new Date(mDate).getTime() + 365 * 24 * 60 * 60 * 1000);
          formatted.push({
            id: `wh-${rm?.id || rmId}`,
            internalBatchNo: `BATCH-${rawClean}-001`,
            supplierBatchNo: 'BATCH-01',
            mfgBatchNo: 'BATCH-01',
            batchQty: 1,
            weight: '25 kg / 50',
            mfgDate: mDate,
            expiryDate: expDate,
            netQty: stock,
            availableQty: stock,
            storageLocation: 'Primary Warehouse',
            grnNumber: 'GRN-OPENING',
            grnRef: 'GRN-OPENING',
            poNumber: 'PO-OPENING',
            poReferenceNo: 'PO-OPENING',
            supplierName: 'SUP-LOT-DIRECT',
            unitCost: masterRate,
            unitRate: masterRate,
            rate: masterRate,
            source: 'WAREHOUSE_LOT'
          });
        }
      }
    }

    // FEFO Sort: earliest expiry first
    formatted.sort((a, b) => {
      const tA = a.expiryDate ? new Date(a.expiryDate).getTime() : Infinity;
      const tB = b.expiryDate ? new Date(b.expiryDate).getTime() : Infinity;
      return tA - tB;
    });

    return formatted;
  } catch (err) {
    console.error('Error in getBatchesForRawMaterial:', err);
    return [];
  }
};

// Helper to attach FEFO lots to raw material item (supports split allocation across multiple batches)
const attachFefoLotToItem = async (rawItem, rmId) => {
  const lots = await getBatchesForRawMaterial(rmId);
  const reqQty = Number(rawItem.requiredQty || 1);
  const cleanUom = rawItem.selectedUom || rawItem.unit || 'units';

  if (lots && lots.length > 0) {
    let remainingNeeded = reqQty;
    const allocatedBatches = [];

    for (const lot of lots) {
      if (remainingNeeded <= 0) break;
      const avail = Number(lot.netQty || lot.availableQty || 0);
      if (avail <= 0) continue;
      const take = Number(Math.min(avail, remainingNeeded).toFixed(4));
      allocatedBatches.push({
        batchId: lot.id,
        internalBatchNo: lot.internalBatchNo,
        supplierBatchNo: lot.supplierBatchNo,
        mfgBatchNo: lot.mfgBatchNo || lot.supplierBatchNo,
        batchQty: lot.batchQty || 1,
        weight: lot.weight,
        grnNumber: lot.grnNumber,
        poNumber: lot.poNumber,
        mfgDate: lot.mfgDate,
        expiryDate: lot.expiryDate,
        allocatedQty: take,
        availableQty: avail,
        uom: cleanUom
      });
      remainingNeeded = Number((remainingNeeded - take).toFixed(4));
    }

    if (allocatedBatches.length === 0) {
      const earliest = lots[0];
      allocatedBatches.push({
        batchId: earliest.id,
        internalBatchNo: earliest.internalBatchNo,
        supplierBatchNo: earliest.supplierBatchNo,
        mfgBatchNo: earliest.mfgBatchNo || earliest.supplierBatchNo,
        batchQty: earliest.batchQty || 1,
        weight: earliest.weight,
        grnNumber: earliest.grnNumber,
        poNumber: earliest.poNumber,
        mfgDate: earliest.mfgDate,
        expiryDate: earliest.expiryDate,
        allocatedQty: reqQty,
        availableQty: Number(earliest.netQty || earliest.availableQty || 0),
        uom: cleanUom
      });
    }

    const first = allocatedBatches[0];
    const combinedSummary = allocatedBatches.length > 1
      ? allocatedBatches.map(b => `${b.internalBatchNo} (${b.allocatedQty} ${cleanUom})`).join(' + ')
      : first.internalBatchNo;

    return {
      ...rawItem,
      allocatedBatches,
      allocatedBatchId: first.batchId,
      internalBatchNo: combinedSummary,
      supplierBatchNo: first.supplierBatchNo,
      mfgBatchNo: first.mfgBatchNo || first.supplierBatchNo,
      batchQty: first.batchQty || 1,
      weight: first.weight,
      grnNumber: first.grnNumber,
      poNumber: first.poNumber,
      mfgDate: first.mfgDate,
      expiryDate: first.expiryDate,
      lotNetQty: allocatedBatches.reduce((s, b) => s + b.allocatedQty, 0)
    };
  }

  // Fallback default warehouse lot
  const defLot = {
    batchId: `wh-${rmId}`,
    internalBatchNo: `BATCH-RM-001`,
    supplierBatchNo: `BATCH-01`,
    mfgBatchNo: `BATCH-01`,
    batchQty: 1,
    weight: '25 kg / 50',
    grnNumber: 'GRN-OPENING',
    poNumber: 'PO-OPENING',
    mfgDate: new Date(),
    expiryDate: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
    allocatedQty: reqQty,
    availableQty: Math.max(100, reqQty),
    uom: cleanUom
  };

  return {
    ...rawItem,
    allocatedBatches: [defLot],
    allocatedBatchId: defLot.batchId,
    internalBatchNo: defLot.internalBatchNo,
    supplierBatchNo: defLot.supplierBatchNo,
    mfgDate: defLot.mfgDate,
    expiryDate: defLot.expiryDate,
    lotNetQty: reqQty
  };
};

// Helper to format clean human UOM (never UUID)
const getCleanUom = (val, rm) => {
  if (val && typeof val === 'string' && !val.includes('-') && val.length < 20) {
    return val;
  }
  if (rm?.uoms && Array.isArray(rm.uoms) && rm.uoms.length > 0) {
    return rm.uoms[0].abbreviation || rm.uoms[0].name || 'kg';
  }
  if (rm?.consumptionUnit && !rm.consumptionUnit.includes('-')) {
    return rm.consumptionUnit;
  }
  return 'kg';
};

// Common Recipe Recommendation Handler (Auto-Learned or Subcategory Base or BOM)
const getProductRecipeHandler = async (req, res, next) => {
  try {
    const { productId } = req.params;
    const { qty = 1 } = req.query;
    const batchQty = Math.max(1, Number(qty) || 1);

    // 1. Check if product has an auto-learned recipe from previous runs
    const learned = await prisma.productLearnedRecipe.findUnique({
      where: { productId },
      include: {
        items: {
          include: { 
            rawMaterial: {
              include: { uoms: true, category: true }
            } 
          },
          orderBy: { seqNo: 'asc' }
        }
      }
    });

    if (learned && learned.items && learned.items.length > 0) {
      const items = await Promise.all(
        learned.items.map(async (item) => {
          const rm = item.rawMaterial;
          const requiredQty = Number(item.consumptionPerUnit) * batchQty;
          const currentStock = Number(rm.currentStock || 0);
          const cleanUom = getCleanUom(item.selectedUom, rm);

          const baseObj = {
            rmId: item.rmId,
            rawMaterialId: item.rmId,
            name: rm.name,
            code: rm.code,
            unit: cleanUom,
            selectedUom: cleanUom,
            hasAlternateUom: Boolean(rm.hasAlternateUom),
            alternateUom: rm.alternateUom,
            conversionFactor: Number(rm.conversionFactor || 1.0),
            baseUomQty: Number(rm.baseUomQty || 1.0),
            alternateUomQty: Number(rm.alternateUomQty || 1.0),
            consumptionPerUnit: Number(item.consumptionPerUnit),
            requiredQty,
            availableStock: currentStock,
            unitCost: Number(item.unitCost || rm.ratePerUnit || 0),
            totalCost: requiredQty * Number(item.unitCost || rm.ratePerUnit || 0),
            status: currentStock >= requiredQty ? 'Sufficient' : 'Insufficient',
            categoryType: item.categoryType || rm.category?.name || 'Key Raw Material',
            isLearned: true
          };

          return attachFefoLotToItem(baseObj, item.rmId);
        })
      );

      return res.json({
        source: 'LEARNED',
        title: 'Auto-Learned Recipe',
        description: `Auto-recommended formulation based on previous batch`,
        wastagePercent: Number(learned.wastagePercent || 6.0),
        overheadPercent: Number(learned.overheadPercent || 10.0),
        sopSteps: learned.sopSteps || null,
        items
      });
    }

    // 2. Check if product's subcategory has a Base Template (Excel Recipe Base)
    const product = await prisma.finishedProduct.findUnique({
      where: { id: productId },
      include: {
        subcategory: {
          include: {
            baseTemplates: {
              include: {
                items: {
                  include: { 
                    rawMaterial: {
                      include: { uoms: true, category: true }
                    } 
                  },
                  orderBy: { seqNo: 'asc' }
                }
              }
            }
          }
        },
        bom: {
          include: { 
            rawMaterial: {
              include: { uoms: true, category: true }
            } 
          }
        }
      }
    });

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    let baseTemplate = product.subcategory?.baseTemplates?.[0];
    if (!baseTemplate && product.subcategoryId) {
      baseTemplate = await prisma.productBaseTemplate.findFirst({
        where: { subcategoryId: product.subcategoryId },
        include: {
          items: {
            include: { 
              rawMaterial: {
                include: { uoms: true, category: true }
              } 
            },
            orderBy: { seqNo: 'asc' }
          }
        }
      });
    }

    if (!baseTemplate) {
      baseTemplate = await prisma.productBaseTemplate.findFirst({
        where: {
          OR: [
            { groupName: { equals: product.category?.name, mode: 'insensitive' } },
            { name: { contains: 'Base', mode: 'insensitive' } }
          ]
        },
        include: {
          items: {
            include: { 
              rawMaterial: {
                include: { uoms: true, category: true }
              } 
            },
            orderBy: { seqNo: 'asc' }
          }
        }
      });
    }

    if (baseTemplate && baseTemplate.items && baseTemplate.items.length > 0) {
      const scale = batchQty > 0 ? (batchQty / 100) : 1;
      const items = await Promise.all(
        baseTemplate.items.map(async (item) => {
          const rm = item.rawMaterial;
          const requiredQty = Number(item.defaultQty) * scale;
          const currentStock = Number(rm?.currentStock || 0);
          const cleanUom = getCleanUom(item.uom, rm);

          const baseObj = {
            rmId: item.rmId,
            rawMaterialId: item.rmId,
            name: rm?.name || 'Raw Material',
            code: rm?.code || 'RM',
            unit: cleanUom,
            selectedUom: cleanUom,
            hasAlternateUom: Boolean(rm?.hasAlternateUom),
            alternateUom: rm?.alternateUom,
            conversionFactor: Number(rm?.conversionFactor || 1.0),
            baseUomQty: Number(rm?.baseUomQty || 1.0),
            alternateUomQty: Number(rm?.alternateUomQty || 1.0),
            consumptionPerUnit: Number(item.defaultQty) / 100,
            requiredQty,
            availableStock: currentStock,
            unitCost: Number(item.estimatedRate || rm?.ratePerUnit || 0),
            totalCost: requiredQty * Number(item.estimatedRate || rm?.ratePerUnit || 0),
            status: currentStock >= requiredQty ? 'Sufficient' : 'Insufficient',
            categoryType: item.categoryType || rm?.category?.name || 'Key Raw Material',
            isOverhead: item.isOverhead,
            isBaseTemplate: true
          };

          return attachFefoLotToItem(baseObj, item.rmId);
        })
      );

      return res.json({
        source: 'SUBCATEGORY_BASE',
        title: baseTemplate.name,
        description: `Subcategory template (${product.subcategory?.name || baseTemplate.name})`,
        wastagePercent: Number(baseTemplate.wastagePercent || 6.0),
        overheadPercent: Number(baseTemplate.overheadPercent || 10.0),
        sopSteps: baseTemplate.sopSteps || product.sopSteps || null,
        items
      });
    }

    // 3. Fallback to existing ProductBOM if any
    if (product.bom && product.bom.length > 0) {
      const items = await Promise.all(
        product.bom.map(async (b) => {
          const rm = b.rawMaterial;
          const requiredQty = Number(b.consumptionPerUnit) * batchQty;
          const currentStock = Number(rm.currentStock || 0);
          const cleanUom = getCleanUom(null, rm);

          const baseObj = {
            rmId: b.rmId,
            rawMaterialId: b.rmId,
            name: rm.name,
            code: rm.code,
            unit: cleanUom,
            selectedUom: cleanUom,
            hasAlternateUom: Boolean(rm.hasAlternateUom),
            alternateUom: rm.alternateUom,
            conversionFactor: Number(rm.conversionFactor || 1.0),
            baseUomQty: Number(rm.baseUomQty || 1.0),
            alternateUomQty: Number(rm.alternateUomQty || 1.0),
            consumptionPerUnit: Number(b.consumptionPerUnit),
            requiredQty,
            availableStock: currentStock,
            unitCost: Number(b.unitPrice || rm.ratePerUnit || 0),
            totalCost: requiredQty * Number(b.unitPrice || rm.ratePerUnit || 0),
            status: currentStock >= requiredQty ? 'Sufficient' : 'Insufficient',
            categoryType: rm.category?.name || 'Key Raw Material'
          };

          return attachFefoLotToItem(baseObj, b.rmId);
        })
      );

      return res.json({
        source: 'PRODUCT_BOM',
        title: 'Product BOM Formulation',
        description: 'Standard product BOM',
        wastagePercent: 6.0,
        overheadPercent: 10.0,
        sopSteps: product.sopSteps || null,
        items
      });
    }

    // 4. Default empty for fresh formulation
    return res.json({
      source: 'NONE',
      title: 'Custom Formulation',
      description: 'Manager enters raw materials & SOP for this batch',
      wastagePercent: 6.0,
      overheadPercent: 10.0,
      sopSteps: product.sopSteps || null,
      items: []
    });
  } catch (err) {
    next(err);
  }
};

// Mount both recommendation route and alias route
router.get('/recipe-recommendation/:productId', authenticateToken, getProductRecipeHandler);
router.get('/recipe/:productId', authenticateToken, getProductRecipeHandler);

// GET /api/production/rm-batches/:rmId - FEFO available inventory lots
router.get('/rm-batches/:rmId', authenticateToken, async (req, res, next) => {
  try {
    const { rmId } = req.params;
    const formatted = await getBatchesForRawMaterial(rmId);
    res.json(formatted);
  } catch (err) {
    next(err);
  }
});

// Helper: Metadata for raw material (latest PO, latest & next continuing batch)
const getRmBatchMetadata = async (rmId, rmName) => {
  try {
    let rm = await prisma.rawMaterial.findFirst({
      where: {
        OR: [
          { id: rmId },
          { code: rmId },
          ...(rmName ? [{ name: { equals: rmName, mode: 'insensitive' } }] : [])
        ]
      }
    });

    const effectiveRmId = rm?.id || rmId;
    const effectiveName = rm?.name || rmName || 'RAW MATERIAL';
    const cleanCode = (effectiveName || 'RM').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);

    // 1. Find latest PO
    let latestPo = await prisma.rawMaterialPO.findFirst({
      where: {
        deletedAt: null,
        OR: [
          { rmId: effectiveRmId },
          ...(rm?.code ? [{ rmId: rm.code }] : []),
          ...(effectiveName ? [{ name: { equals: effectiveName, mode: 'insensitive' } }] : [])
        ]
      },
      orderBy: { createdAt: 'desc' },
      include: { supplier: true }
    });

    if (!latestPo) {
      const candidatePos = await prisma.rawMaterialPO.findMany({
        where: { deletedAt: null },
        orderBy: { createdAt: 'desc' },
        take: 50,
        include: { supplier: true }
      });
      for (const p of candidatePos) {
        if (Array.isArray(p.items)) {
          const match = p.items.some(it =>
            it.rmId === effectiveRmId ||
            it.rmId === rm?.code ||
            (it.name && it.name.trim().toLowerCase() === effectiveName.trim().toLowerCase())
          );
          if (match) {
            latestPo = p;
            break;
          }
        }
      }
    }

    const latestPoNumber = latestPo?.referenceNo || latestPo?.poNumber || null;
    const latestSupplier = latestPo?.supplier?.name || null;
    const latestRate = Number(
      latestPo?.ratePerUnit ||
      latestPo?.unitPrice ||
      (Array.isArray(latestPo?.items) && latestPo.items[0]?.rate) ||
      rm?.ratePerUnit ||
      54
    );

    // 2. Next continuing batch number
    let nextSeq = 1;
    let maxFoundSeq = 0;
    try {
      const auto = await getNextBatchForRM(effectiveRmId, effectiveName, prisma);
      if (auto && auto.sequence) {
        nextSeq = auto.sequence;
        maxFoundSeq = Math.max(maxFoundSeq, auto.sequence - 1);
      }
    } catch (err) {
      console.warn('getNextBatchForRM warning:', err.message);
    }

    // Inspect InventoryBatch for existing batches matching cleanCode or rawMaterialId
    try {
      const invLots = await prisma.inventoryBatch.findMany({
        where: {
          OR: [
            { batchNumber: { contains: cleanCode, mode: 'insensitive' } },
            { rawMaterialId: effectiveRmId }
          ]
        },
        select: { batchNumber: true, costPerUnit: true }
      });
      for (const ib of invLots) {
        if (!ib.batchNumber) continue;
        const m = ib.batchNumber.match(/(\d+)$/);
        if (m && m[1]) {
          const parsed = parseInt(m[1], 10);
          if (!isNaN(parsed) && parsed > maxFoundSeq) {
            maxFoundSeq = parsed;
          }
        }
      }
    } catch (_) {}

    // Inspect GRNReceiveItem for existing batches
    try {
      const grnLots = await prisma.gRNReceiveItem.findMany({
        where: {
          OR: [
            { batchNumber: { contains: cleanCode, mode: 'insensitive' } },
            { rmId: effectiveRmId }
          ]
        },
        select: { batchNumber: true }
      });
      for (const gi of grnLots) {
        if (!gi.batchNumber) continue;
        const m = gi.batchNumber.match(/(\d+)$/);
        if (m && m[1]) {
          const parsed = parseInt(m[1], 10);
          if (!isNaN(parsed) && parsed > maxFoundSeq) {
            maxFoundSeq = parsed;
          }
        }
      }
    } catch (_) {}

    // Inspect production_batch_allocations table as well
    try {
      const allocBatches = await prisma.$queryRawUnsafe(
        `SELECT lot_number FROM "production_batch_allocations" WHERE lot_number LIKE $1`,
        `BATCH-${cleanCode}-%`
      );
      if (Array.isArray(allocBatches)) {
        for (const ab of allocBatches) {
          const m = (ab.lot_number || '').match(/(\d+)$/);
          if (m && m[1]) {
            const parsed = parseInt(m[1], 10);
            if (!isNaN(parsed) && parsed > maxFoundSeq) {
              maxFoundSeq = parsed;
            }
          }
        }
      }
    } catch (e) {}

    nextSeq = Math.max(nextSeq, maxFoundSeq + 1);
    const nextBatchNumber = `BATCH-${cleanCode}-${String(nextSeq).padStart(3, '0')}`;
    const latestBatchNumber = maxFoundSeq > 0 ? `BATCH-${cleanCode}-${String(maxFoundSeq).padStart(3, '0')}` : null;

    return {
      rmId: effectiveRmId,
      rmName: effectiveName,
      cleanCode,
      latestPoNumber: latestPoNumber || 'PO-MANUAL-OVERRIDE',
      latestSupplierName: latestSupplier || 'SUP-LOT-DIRECT',
      latestRate,
      latestBatchNumber,
      nextBatchNumber,
      defaultGrnNumber: 'GRN-MANUAL-OVERRIDE',
      sequence: nextSeq
    };
  } catch (err) {
    console.error('Error in getRmBatchMetadata:', err);
    const clean = (rmName || 'RM').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 24);
    return {
      rmId,
      rmName,
      cleanCode: clean,
      latestPoNumber: 'PO-MANUAL-OVERRIDE',
      latestSupplierName: 'SUP-LOT-DIRECT',
      latestRate: 54,
      latestBatchNumber: null,
      nextBatchNumber: `BATCH-${clean}-001`,
      defaultGrnNumber: 'GRN-MANUAL-OVERRIDE',
      sequence: 1
    };
  }
};

// GET /api/production/rm-batch-meta/:rmId - Metadata for raw material (latest PO, latest & next continuing batch)
router.get('/rm-batch-meta/:rmId', authenticateToken, async (req, res, next) => {
  try {
    const { rmId } = req.params;
    const { rmName } = req.query;
    const meta = await getRmBatchMetadata(rmId, rmName);
    res.json(meta);
  } catch (err) {
    next(err);
  }
});

// POST /api/production/rm-batch-manual - Register continuing / manual batch directly into InventoryBatch & update stock
router.post('/rm-batch-manual', authenticateToken, async (req, res, next) => {
  try {
    const {
      rawMaterialId,
      batchNumber,
      supplierBatchNo,
      poNumber,
      grnNumber,
      availableQty = 100,
      unitRate = 0,
      expiryDate,
      mfgDate,
      storageLocation = 'Central Store / Floor Manual'
    } = req.body;

    if (!rawMaterialId || !batchNumber) {
      return res.status(400).json({ error: 'rawMaterialId and batchNumber are required' });
    }

    const rm = await prisma.rawMaterial.findFirst({
      where: {
        OR: [
          { id: rawMaterialId },
          { code: rawMaterialId }
        ]
      }
    });

    const targetRmId = rm?.id || rawMaterialId;
    const cleanBatchNo = String(batchNumber).trim().toUpperCase();

    let existing = await prisma.inventoryBatch.findFirst({
      where: { batchNumber: cleanBatchNo }
    });

    let createdBatch = null;
    const expDate = expiryDate ? new Date(expiryDate) : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000);
    const mDate = mfgDate ? new Date(mfgDate) : new Date();

    if (existing) {
      createdBatch = await prisma.inventoryBatch.update({
        where: { id: existing.id },
        data: {
          netQty: { increment: Number(availableQty || 0) },
          costPerUnit: unitRate > 0 ? Number(unitRate) : existing.costPerUnit,
          updatedAt: new Date()
        }
      });
    } else {
      createdBatch = await prisma.inventoryBatch.create({
        data: {
          rawMaterialId: targetRmId,
          rawMaterialName: rm?.name || 'Raw Material',
          batchNumber: cleanBatchNo,
          mfgBatchNo: supplierBatchNo || 'SUP-LOT-01',
          netQty: Number(availableQty || 0),
          status: 'AVAILABLE',
          expiryDate: expDate,
          mfgDate: mDate,
          costPerUnit: Number(unitRate || 0),
          storageLocation: storageLocation,
          isManualOverride: true
        }
      });
    }

    if (rm && Number(availableQty) > 0) {
      await prisma.rawMaterial.update({
        where: { id: rm.id },
        data: {
          currentStock: { increment: Number(availableQty) }
        }
      });
    }

    const expStr = expDate.toISOString().split('T')[0];
    const mfgStr = mDate.toISOString().split('T')[0];

    res.status(201).json({
      success: true,
      message: `Batch ${cleanBatchNo} successfully registered in inventory.`,
      batch: {
        id: createdBatch.id,
        internalBatchNo: cleanBatchNo,
        batchNumber: cleanBatchNo,
        supplierBatchNo: supplierBatchNo || 'SUP-LOT-01',
        poNumber: poNumber || 'PO-MANUAL-OVERRIDE',
        grnNumber: grnNumber || 'GRN-MANUAL-OVERRIDE',
        availableQty: Number(createdBatch.netQty || availableQty),
        netQty: Number(createdBatch.netQty || availableQty),
        unitCost: Number(createdBatch.costPerUnit || unitRate),
        unitRate: Number(createdBatch.costPerUnit || unitRate),
        expiryDate: expStr,
        mfgDate: mfgStr,
        isManualOverride: true
      }
    });
  } catch (err) {
    console.error('Error creating manual inventory batch:', err);
    next(err);
  }
});

// GET /api/production/:id - Batch Detail
router.get('/:id', authenticateToken, async (req, res, next) => {
  try {
    const batch = await prisma.productionBatchNew.findFirst({
      where: { id: req.params.id, deletedAt: null },
      include: {
        product: { include: { unit: true, category: true } },
        currentStage: true,
        rmUsages: { include: { rawMaterial: true } },
        order: { include: { customer: true } },
        creator: { select: { id: true, name: true } },
        qcTests: { include: { tester: { select: { name: true, email: true } } } }
      }
    });

    if (!batch) {
      return res.status(404).json({ error: 'Production batch not found' });
    }

    // Fetch timing logs from auditLogs
    const logs = await prisma.auditLog.findMany({
      where: { tableName: 'production_batches', recordId: req.params.id },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: 'asc' }
    });

    res.json({
      ...batch,
      auditLogs: logs
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/production - Create Production Batch
router.post('/', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'LAB_ASSISTANT', 'MATERIALS_RECEIVER', 'PURCHASE_ACCOUNTANT', 'PRODUCTION_STAFF', 'SALES_TEAM']), async (req, res, next) => {
  try {
    const schema = z.object({
      productId: z.string(),
      productionType: z.string().optional().default('Make to Stock').transform(val => {
        if (val === 'Order-Based' || val === 'Make to Order') return 'Make to Order';
        return 'Make to Stock';
      }),
      status: z.string().default('Planned'),
      startDate: z.string(),
      completeDate: z.string().optional().nullable(),
      batchNo: z.string().optional().nullable(),
      expiryDays: z.coerce.number().positive(),
      quantity: z.coerce.number().positive(),
      note: z.string().optional().nullable(),
      attachmentPath: z.string().optional().nullable(),
      profitMargin: z.coerce.number().optional().nullable(),
      cgst: z.coerce.number().optional().nullable(),
      sgst: z.coerce.number().optional().nullable(),
      igst: z.coerce.number().optional().nullable(),
      orderId: z.string().optional().nullable().transform(v => (!v || v === '' ? null : v)),
      wastagePercent: z.coerce.number().optional().nullable(),
      overheadPercent: z.coerce.number().optional().nullable(),
      sopSteps: z.any().optional().nullable(),
      customBom: z.array(z.object({
        rmId: z.string(),
        requiredQty: z.coerce.number().positive(),
        unitCost: z.coerce.number().optional().nullable(),
        selectedUom: z.string().optional().nullable(),
        inputQty: z.coerce.number().optional().nullable(),
        conversionFactorUsed: z.coerce.number().optional().nullable(),
        allocatedBatchId: z.string().optional().nullable(),
        internalBatchNo: z.string().optional().nullable(),
        supplierBatchNo: z.string().optional().nullable(),
        mfgDate: z.string().optional().nullable(),
        expiryDate: z.string().optional().nullable(),
        categoryType: z.string().optional().nullable(),
        allocatedBatches: z.array(z.object({
          batchId: z.string().optional().nullable(),
          internalBatchNo: z.string().optional().nullable(),
          supplierBatchNo: z.string().optional().nullable(),
          mfgDate: z.string().optional().nullable(),
          expiryDate: z.string().optional().nullable(),
          allocatedQty: z.coerce.number().optional().nullable(),
          availableQty: z.coerce.number().optional().nullable(),
          uom: z.string().optional().nullable()
        })).optional().nullable()
      })).optional()
    });

    const data = schema.parse(req.body);

    const batch = await prisma.$transaction(async (tx) => {
      // 1. Lock and generate reference
      const referenceNo = await generateBatchReference(tx);

      // 2. Fetch product BOM
      const product = await tx.finishedProduct.findUnique({
        where: { id: data.productId },
        include: { bom: { include: { rawMaterial: true } } }
      });

      if (!product) {
        throw new Error('Product not found');
      }

      let totalCost = 0;
      if (data.customBom && data.customBom.length > 0) {
        totalCost = data.customBom.reduce((sum, item) => sum + (Number(item.requiredQty) * Number(item.unitCost || 0)), 0);
      } else {
        totalCost = Number(product.totalCost) * data.quantity;
      }

      const profitMargin = data.profitMargin !== undefined ? data.profitMargin : Number(product.profitMargin);
      const cgst = data.cgst !== undefined ? data.cgst : Number(product.cgst);
      const sgst = data.sgst !== undefined ? data.sgst : Number(product.sgst);
      const igst = data.igst !== undefined ? data.igst : Number(product.igst);
      const salePrice = totalCost * (1 + profitMargin / 100);

      // 3. Create production batch
      let safeUserId = null;
      if (req.user?.id) {
        const userExists = await tx.user.findUnique({
          where: { id: String(req.user.id) },
          select: { id: true }
        });
        if (userExists) {
          safeUserId = userExists.id;
        }
      }
      if (!safeUserId) {
        const defaultUser = await tx.user.findFirst({ select: { id: true } });
        safeUserId = defaultUser?.id;
      }

      const newBatch = await tx.productionBatchNew.create({
        data: {
          referenceNo,
          productId: data.productId,
          productionType: data.productionType,
          status: data.status,
          startDate: new Date(data.startDate),
          completeDate: data.completeDate ? new Date(data.completeDate) : null,
          batchNo: data.batchNo || null,
          expiryDays: data.expiryDays,
          quantity: data.quantity,
          remainingQty: data.quantity,
          partiallyDoneQty: 0,
          totalCost,
          profitMargin,
          cgst,
          sgst,
          igst,
          salePrice,
          note: data.note || null,
          attachmentPath: data.attachmentPath || null,
          createdBy: safeUserId,
          orderId: data.orderId || null
        }
      });

      // 4. Create raw material usage rows and reserve raw materials (deduct stock if In Progress)
      const bomItems = (data.customBom && data.customBom.length > 0)
        ? data.customBom.map(item => ({
            rmId: item.rmId,
            requiredQty: Number(item.requiredQty),
            unitPrice: item.unitCost || 0,
            selectedUom: item.selectedUom,
            inputQty: item.inputQty,
            conversionFactorUsed: item.conversionFactorUsed,
            allocatedBatchId: item.allocatedBatchId,
            internalBatchNo: item.internalBatchNo,
            supplierBatchNo: item.supplierBatchNo,
            mfgDate: item.mfgDate ? new Date(item.mfgDate) : null,
            expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
            categoryType: item.categoryType,
            allocatedBatches: Array.isArray(item.allocatedBatches) ? item.allocatedBatches : []
          }))
        : product.bom.map(item => ({
            rmId: item.rmId,
            requiredQty: Number(item.consumptionPerUnit) * data.quantity,
            unitPrice: item.unitPrice,
            selectedUom: null,
            inputQty: null,
            conversionFactorUsed: 1.0,
            allocatedBatchId: null,
            internalBatchNo: null,
            supplierBatchNo: null,
            mfgDate: null,
            expiryDate: null,
            categoryType: 'Key Raw Material',
            allocatedBatches: []
          }));

      for (const item of bomItems) {
        const rm = await tx.rawMaterial.findFirst({
          where: {
            OR: [
              { id: item.rmId },
              { code: item.rmId }
            ]
          }
        });
        if (!rm) {
          console.warn(`[Production Batch] Skipping non-inventory or unmatched item: ${item.rmId}`);
          continue;
        }
        const requiredQty = resolveUsageQtyToBase(Number(item.requiredQty), {
          selectedUom: item.selectedUom,
          inputQty: item.inputQty,
          conversionFactorUsed: item.conversionFactorUsed
        }, rm);

        const actualRmId = rm.id;
        const unitCost = Number(item.unitPrice || rm.unitPrice || 0);
        const availableQtyAtTime = Number(rm.currentStock || 0);
        const status = availableQtyAtTime >= requiredQty ? 'Sufficient' : 'Insufficient';

        let lotSummary = item.internalBatchNo;
        if (Array.isArray(item.allocatedBatches) && item.allocatedBatches.length > 1) {
          lotSummary = item.allocatedBatches
            .map(b => `${b.internalBatchNo || 'LOT'} (${b.allocatedQty} ${b.uom || ''})`)
            .join(' + ');
        }

        // Create RM usage record with batch & alternate UOM metadata
        await tx.productionBatchRMUsage.create({
          data: {
            batchId: newBatch.id,
            rmId: actualRmId,
            requiredQty,
            availableQtyAtTime,
            actualUsedQty: requiredQty,
            unitCost,
            totalCost: requiredQty * unitCost,
            status,
            selectedUom: item.selectedUom || null,
            inputQty: item.inputQty ? Number(item.inputQty) : null,
            conversionFactorUsed: item.conversionFactorUsed ? Number(item.conversionFactorUsed) : 1.0,
            allocatedBatchId: item.allocatedBatchId || null,
            internalBatchNo: lotSummary || null,
            supplierBatchNo: item.supplierBatchNo || null,
            mfgDate: item.mfgDate ? new Date(item.mfgDate) : null,
            expiryDate: item.expiryDate ? new Date(item.expiryDate) : null
          }
        });

        // Deduct/reserve raw material stock immediately ONLY if In Progress
        if (data.status === 'In Progress' || data.status === 'In-Progress') {
          const newRmStock = Math.max(0, availableQtyAtTime - requiredQty);
          await tx.rawMaterial.update({
            where: { id: actualRmId },
            data: { currentStock: newRmStock }
          });

          // Multi-batch deduction: deduct each allocated lot from InventoryBatch (always normalized to Base UOM)
          if (Array.isArray(item.allocatedBatches) && item.allocatedBatches.length > 0) {
            const prmCtx = {
              uom: item.selectedUom || rm.unitId,
              primaryUom: rm.unitId,
              conversionFactor: item.conversionFactorUsed || rm.conversionFactor,
              takenQty: item.inputQty || requiredQty,
              baseTakenQty: requiredQty
            };
            for (const bAlloc of item.allocatedBatches) {
              const bId = bAlloc.batchId;
              const aQty = resolveAllocatedLotBaseQty(bAlloc, prmCtx, rm);
              if (bId && aQty > 0 && !bId.startsWith('wh-') && !bId.startsWith('custom-')) {
                const lot = await tx.inventoryBatch.findUnique({ where: { id: bId } }).catch(() => null);
                if (lot) {
                  const newLotNet = Math.max(0, Number(lot.netQty) - aQty);
                  await tx.inventoryBatch.update({
                    where: { id: bId },
                    data: {
                      netQty: newLotNet,
                      status: newLotNet <= 0 ? 'DEPLETED' : 'AVAILABLE'
                    }
                  }).catch(() => null);
                }
              }
            }
          } else if (item.allocatedBatchId && !item.allocatedBatchId.startsWith('wh-') && !item.allocatedBatchId.startsWith('custom-')) {
            const lot = await tx.inventoryBatch.findUnique({ where: { id: item.allocatedBatchId } }).catch(() => null);
            if (lot) {
              const newLotNet = Math.max(0, Number(lot.netQty) - requiredQty);
              await tx.inventoryBatch.update({
                where: { id: item.allocatedBatchId },
                data: {
                  netQty: newLotNet,
                  status: newLotNet <= 0 ? 'DEPLETED' : 'AVAILABLE'
                }
              }).catch(() => null);
            }
          }
        }
      }

      // Auto-learn recipe: upsert ProductLearnedRecipe for this product
      if (bomItems.length > 0) {
        const perUnitDivisor = data.quantity > 0 ? Number(data.quantity) : 1;
        const learnedRecipe = await tx.productLearnedRecipe.upsert({
          where: { productId: data.productId },
          create: {
            productId: data.productId,
            sourceBatchId: newBatch.id,
            baseBatchQty: data.quantity,
            wastagePercent: data.wastagePercent !== undefined ? data.wastagePercent : 6.0,
            overheadPercent: data.overheadPercent !== undefined ? data.overheadPercent : 10.0,
            sopSteps: data.sopSteps || null,
            lastUsedAt: new Date()
          },
          update: {
            sourceBatchId: newBatch.id,
            baseBatchQty: data.quantity,
            wastagePercent: data.wastagePercent !== undefined ? data.wastagePercent : 6.0,
            overheadPercent: data.overheadPercent !== undefined ? data.overheadPercent : 10.0,
            sopSteps: data.sopSteps || undefined,
            lastUsedAt: new Date()
          }
        });

        await tx.productLearnedRecipeItem.deleteMany({
          where: { learnedRecipeId: learnedRecipe.id }
        });

        for (let idx = 0; idx < bomItems.length; idx++) {
          const bItem = bomItems[idx];
          const matchedRm = await tx.rawMaterial.findFirst({
            where: {
              OR: [
                { id: bItem.rmId },
                { code: bItem.rmId }
              ]
            }
          });
          if (!matchedRm) continue;

          await tx.productLearnedRecipeItem.create({
            data: {
              learnedRecipeId: learnedRecipe.id,
              seqNo: idx + 1,
              rmId: matchedRm.id,
              consumptionPerUnit: Number(bItem.requiredQty) / perUnitDivisor,
              selectedUom: bItem.selectedUom || 'kg',
              unitCost: bItem.unitPrice || 0,
              categoryType: bItem.categoryType || 'Key Raw Material'
            }
          });
        }
      }

      // 5. If Order-Based, update customer order status to 'In Production'
      if (data.orderId) {
        await tx.customerOrder.update({
          where: { id: data.orderId },
          data: { status: 'In Production' }
        });
      }

      // Write Audit Log
      const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || 'unknown';
      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'CREATE_PRODUCTION_BATCH',
          tableName: 'production_batches',
          recordId: newBatch.id,
          oldValue: undefined,
          newValue: {
            referenceNo,
            productId: data.productId,
            productionType: data.productionType,
            quantity: data.quantity,
            status: data.status
          },
          ip: clientIp
        }
      });

      return newBatch;
    });

    res.status(201).json(batch);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
    res.status(500).json({ error: error.message });
  }
});

// PATCH /api/production/:id/status - Update Status
router.patch('/:id/status', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), (req, res, next) => {
  return productionBatchRedesignController.updateStatus(req, res, next);
});

// POST /api/production/:id/complete - Complete batch, input actual RM used, actual output, return leftovers
router.post('/:id/complete', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR', 'PRODUCTION_STAFF']), async (req, res, next) => {
  try {
    const id = req.params.id;
    const schema = z.object({
      actualOutput: z.coerce.number().positive(),
      rmUsages: z.array(z.object({
        rmId: z.string().uuid(),
        actualUsedQty: z.coerce.number().nonnegative()
      })),
      note: z.string().optional()
    });

    const data = schema.parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      const batch = await tx.productionBatchNew.findUnique({
        where: { id },
        include: { rmUsages: { include: { rawMaterial: true } }, product: true }
      });

      if (!batch) {
        throw new Error('Batch not found');
      }
      if (batch.status === 'Completed' || batch.status === 'qc_passed' || batch.status === 'qc_failed') {
        throw new Error('Batch is already completed or processed');
      }

      // Calculate variance and update RM stock levels
      const rmVariances = [];
      for (const reqUsage of data.rmUsages) {
        const dbUsage = batch.rmUsages.find(u => u.rmId === reqUsage.rmId);
        if (!dbUsage) continue;

        const reservedQty = resolveUsageQtyToBase(Number(dbUsage.requiredQty), dbUsage, dbUsage.rawMaterial);
        const actualUsed = resolveUsageQtyToBase(
          Number(reqUsage.actualUsedQty),
          {
            selectedUom: reqUsage.selectedUom || dbUsage.selectedUom,
            inputQty: reqUsage.inputQty || dbUsage.inputQty,
            conversionFactorUsed: dbUsage.conversionFactorUsed
          },
          dbUsage.rawMaterial,
          reservedQty
        );
        const variance = actualUsed - reservedQty;
        const leftover = reservedQty - actualUsed;

        rmVariances.push({
          rmId: reqUsage.rmId,
          rawMaterialName: dbUsage.rawMaterial.name,
          requiredQty: reservedQty,
          actualUsedQty: actualUsed,
          variance,
          leftover
        });

        // Update RM usage record
        await tx.productionBatchRMUsage.update({
          where: { id: dbUsage.id },
          data: {
            actualUsedQty: actualUsed,
            totalCost: actualUsed * Number(dbUsage.unitCost),
            status: variance > 0 ? 'Exceeded' : 'Sufficient'
          }
        });

        // Update stock
        const rm = await tx.rawMaterial.findUnique({ where: { id: reqUsage.rmId } });
        if (rm) {
          // If batch was already In Progress, requiredQty was reserved, adjust difference (leftover)
          // If batch was Planned/other, deduct actualUsed entirely
          const initialWasInProgress = batch.status === 'In Progress';
          const stockAdjustment = initialWasInProgress ? leftover : -actualUsed;
          const newStock = Math.max(0, Number(rm.currentStock) + stockAdjustment);

          await tx.rawMaterial.update({
            where: { id: reqUsage.rmId },
            data: { currentStock: newStock }
          });

          // Also adjust InventoryBatch lot if allocated
          if (dbUsage.allocatedBatchId) {
            const lot = await tx.inventoryBatch.findUnique({ where: { id: dbUsage.allocatedBatchId } });
            if (lot) {
              const lotAdjustment = initialWasInProgress ? leftover : -actualUsed;
              const newLotNet = Math.max(0, Number(lot.netQty) + lotAdjustment);
              await tx.inventoryBatch.update({
                where: { id: dbUsage.allocatedBatchId },
                data: {
                  netQty: newLotNet,
                  status: newLotNet <= 0 ? 'DEPLETED' : 'AVAILABLE'
                }
              });
            }
          }

          // Fire alert if there's a positive variance (overconsumed RM)
          if (variance > 0) {
            await notificationService.createNotification({
              type: 'RM_VARIANCE_ALERT',
              recipient_roles: ['MAIN_MASTER', 'SUPERVISOR'],
              sender_role: 'SYSTEM',
              sender_id: 'system',
              reference_type: 'PRODUCTION_BATCH',
              reference_id: id,
              message: `Variance Alert: Batch #${batch.referenceNo} overconsumed ${variance.toFixed(2)} units of ${rm.name} (SOP required ${reservedQty})`,
              metadata: { batchId: id, rmId: reqUsage.rmId, variance }
            }, tx);
          }
        }
      }

      // Update production batch
      const completedQty = data.actualOutput !== null && data.actualOutput !== undefined ? data.actualOutput : batch.quantity;
      const updatedBatch = await tx.productionBatchNew.update({
        where: { id },
        data: {
          status: 'Completed',
          completeDate: new Date(),
          actualOutput: data.actualOutput,
          partiallyDoneQty: completedQty,
          remainingQty: 0,
          rmVariance: rmVariances,
          note: data.note || batch.note
        }
      });

      // Lab QC Alert
      await notificationService.createNotification({
        type: 'PRODUCTION_QC_REQUIRED',
        recipient_roles: ['LAB_ASSISTANT', 'MAIN_MASTER'],
        sender_role: req.user.role,
        sender_id: req.user.id,
        reference_type: 'PRODUCTION_BATCH',
        reference_id: id,
        message: `Batch #${batch.referenceNo} production completed — QC Check required for ${batch.product.name}`,
        metadata: {
          batchId: id,
          referenceNo: batch.referenceNo,
          productName: batch.product.name
        }
      }, tx);

      // Write Audit Log
      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'COMPLETE_PRODUCTION_BATCH',
          tableName: 'production_batches',
          recordId: id,
          oldValue: { status: batch.status },
          newValue: { status: 'Completed', actualOutput: data.actualOutput, rmVariance: rmVariances },
          ip: req.ip || '127.0.0.1'
        }
      });

      return updatedBatch;
    });

    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
    res.status(500).json({ error: error.message });
  }
});

module.exports = router;
