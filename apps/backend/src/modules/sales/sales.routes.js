const express = require('express');
const { z } = require('zod');
const prisma = require('../../database/prisma');
const authenticateToken = require('../../middlewares/auth.middleware');
const roleMiddleware = require('../../middlewares/role.middleware');
const notificationService = require('../notifications/notifications.service');
const { emitActivityNotification } = require('../../utils/auditAndNotify');
const { ensureCustomerOrderSourceColumn } = require('../../database/migrations/ensure_customer_portal_schema');

const router = express.Router();

router.use(async (req, res, next) => {
  await ensureCustomerOrderSourceColumn().catch(() => {});
  next();
});

// Helper to generate invoice reference (CO-XXXXXX)
const generateInvoiceReference = async (tx) => {
  const result = await tx.$queryRaw`
    SELECT reference_no FROM customer_orders 
    WHERE reference_no LIKE 'CO-%' 
    ORDER BY reference_no DESC 
    LIMIT 1 
    FOR UPDATE
  `;
  const lastRecord = Array.isArray(result) && result.length > 0 ? result[0] : null;

  if (!lastRecord || !lastRecord.reference_no) {
    return 'CO-000001';
  }

  const lastNumberStr = lastRecord.reference_no.split('-')[1];
  const lastNumber = parseInt(lastNumberStr, 10);
  const nextNumber = lastNumber + 1;
  return `CO-${String(nextNumber).padStart(6, '0')}`;
};

// Helper to generate return reference (SR-XXXXXX)
const generateReturnReference = async (tx) => {
  const result = await tx.$queryRaw`
    SELECT return_no FROM sales_returns 
    ORDER BY return_no DESC 
    LIMIT 1 
    FOR UPDATE
  `;
  const lastRecord = Array.isArray(result) && result.length > 0 ? result[0] : null;

  if (!lastRecord || !lastRecord.return_no) {
    return 'SR-000001';
  }

  const match = lastRecord.return_no.match(/(\d+)$/);
  const lastNumber = match ? parseInt(match[1], 10) : 0;
  const nextNumber = isNaN(lastNumber) ? 1 : lastNumber + 1;
  return `SR-${String(nextNumber).padStart(6, '0')}`;
};

// FIFO Allocation Helper Function
const allocateFIFOStock = async (productId, quantity, tx) => {
  const allocations = [];
  let remainingToAllocate = Number(quantity);
  const coveredBatchIds = new Set();

  // 1. Multi-Day / Multi-Product Sellable Stock Lots (FEFO order)
  try {
    const lots = await tx.$queryRawUnsafe(`
      SELECT l.id AS lot_id, l.batch_id, l.product_batch_no, l.reference_no, l.remaining_qty
      FROM finished_product_stock_lots l
      LEFT JOIN production_batches pb ON pb.id = l.batch_id
      WHERE l.product_id = $1
        AND l.is_sellable = TRUE
        AND l.remaining_qty > 0
        AND pb.deleted_at IS NULL
      ORDER BY l.expiry_date ASC NULLS LAST, l.created_at ASC;
    `, productId);

    for (const l of lots || []) {
      coveredBatchIds.add(l.batch_id);
      if (remainingToAllocate <= 0) break;
      const avail = Number(l.remaining_qty || 0);
      if (avail > 0) {
        const allocateQty = Math.min(avail, remainingToAllocate);
        allocations.push({
          batchId: l.batch_id,
          lotId: l.lot_id,
          batchNo: l.product_batch_no,
          quantity: allocateQty,
          referenceNo: l.reference_no || l.product_batch_no
        });
        remainingToAllocate -= allocateQty;
      }
    }
  } catch (_) {}

  // 2. Fallback to legacy single-product QC-passed / Completed batches
  const batches = await tx.productionBatchNew.findMany({
    where: {
      productId,
      status: { in: ['qc_passed', 'Completed'] },
      deletedAt: null
    },
    orderBy: {
      expiryDate: 'asc'
    }
  });

  for (const batch of batches) {
    if (remainingToAllocate <= 0) break;
    if (coveredBatchIds.has(batch.id)) continue;

    // Calculate net stock in this batch
    const sumIn = await tx.productStockMovement.aggregate({
      where: { productId, batchId: batch.id, direction: 1 },
      _sum: { quantity: true }
    });
    const sumOut = await tx.productStockMovement.aggregate({
      where: { productId, batchId: batch.id, direction: -1 },
      _sum: { quantity: true }
    });

    const batchIn = Number(sumIn._sum.quantity || 0);
    const batchOut = Number(sumOut._sum.quantity || 0);
    const batchAvailable = batchIn - batchOut;

    if (batchAvailable > 0) {
      const allocateQty = Math.min(batchAvailable, remainingToAllocate);
      allocations.push({
        batchId: batch.id,
        lotId: null,
        batchNo: batch.batchNo || batch.referenceNo,
        quantity: allocateQty,
        referenceNo: batch.referenceNo
      });
      remainingToAllocate -= allocateQty;
    }
  }

  if (remainingToAllocate > 0) {
    throw new Error(`Insufficient stock in QC-passed batches for product. Shortfall: ${remainingToAllocate} units.`);
  }

  return allocations;
};

// POST /api/sales/pos - POS checkout endpoint
router.post('/pos', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SALES_TEAM']), async (req, res, next) => {
  try {
    const schema = z.object({
      customerId: z.string().uuid().optional(),
      items: z.array(z.object({
        productId: z.string().uuid(),
        quantity: z.coerce.number().positive(),
        unitPrice: z.coerce.number().positive(),
        discount: z.coerce.number().default(0)
      })),
      paymentMode: z.enum(['Cash', 'UPI', 'Card', 'Bank Transfer', 'Credit', 'Complimentary', 'Split']),
      amountPaid: z.coerce.number().nonnegative(),
      taxType: z.string().default('Exclusive'),
      taxRegNo: z.string().optional(),
      
      // Extended properties
      isComplimentary: z.boolean().optional(),
      complimentaryReason: z.string().optional(),
      complimentaryIssuedTo: z.string().optional(),
      managerPin: z.string().optional(),
      splitCash: z.coerce.number().optional(),
      splitDigital: z.coerce.number().optional(),
      deliveryDetails: z.object({
        deliveryDate: z.string(),
        deliveryAddress: z.string(),
        deliveryCharge: z.coerce.number().default(0),
        driverName: z.string().optional(),
        specialNotes: z.string().optional()
      }).optional(),
      discountReason: z.string().optional(),
      loyaltyPointsRedeemed: z.coerce.number().optional()
    });

    const data = schema.parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      // Find customer (or default to walk-in)
      let customer = null;
      if (data.customerId) {
        customer = await tx.customer.findUnique({ where: { id: data.customerId } });
      }

      if (!customer) {
        // Fallback or find generic customer
        customer = await tx.customer.findFirst({ where: { customerType: 'RETAIL', status: 'ACTIVE' } });
        if (!customer) {
          throw new Error('Please configure at least one Retail Customer in settings first.');
        }
      }

      // If credit purchase, enforce limits
      if (data.paymentMode === 'Credit') {
        if (customer.customerType === 'RETAIL') {
          throw new Error('Credit payment is only allowed for registered Trade Distributors.');
        }
        const activeInvoices = await tx.customerOrder.findMany({
          where: { customerId: customer.id, type: 'Invoice', deletedAt: null }
        });
        const outstanding = activeInvoices.reduce((sum, o) => sum + Number(o.totalSubtotal), 0);
        if (outstanding + totalSubtotal > Number(customer.creditLimit)) {
          throw new Error(`Credit limit exceeded! Customer outstanding is ₹${outstanding.toFixed(2)}, limit is ₹${Number(customer.creditLimit).toFixed(2)}.`);
        }
      }

      // If complimentary, verify PIN
      if (data.paymentMode === 'Complimentary') {
        if (!data.managerPin || data.managerPin !== '9999') {
          throw new Error('Manager PIN required for complimentary issue.');
        }
      }

      const referenceNo = await generateInvoiceReference(tx);
      let totalSubtotal = 0;
      let totalCost = 0;
      let totalProfit = 0;
      const invoiceItems = [];

      // Perform FIFO stock allocations and pricing aggregates
      for (const item of data.items) {
        const prod = await tx.finishedProduct.findUnique({ where: { id: item.productId } });
        if (!prod) throw new Error(`Product not found for ID: ${item.productId}`);

        // Allocate using FIFO
        const allocations = await allocateFIFOStock(item.productId, item.quantity, tx);

        // Record stock movements & decrement lot/product counters for each allocation
        for (const alloc of allocations) {
          if (alloc.lotId) {
            await tx.$executeRawUnsafe(`
              UPDATE finished_product_stock_lots
              SET remaining_qty = GREATEST(0, remaining_qty - $1), updated_at = CURRENT_TIMESTAMP
              WHERE id = $2::uuid;
            `, Number(alloc.quantity || 0), alloc.lotId).catch(() => {});
          }

          await tx.productStockMovement.create({
            data: {
              productId: item.productId,
              batchId: alloc.batchId,
              type: 'order_allocation',
              quantity: alloc.quantity,
              direction: -1,
              note: `POS sale checkout (Batch ${alloc.batchNo || alloc.referenceNo})`,
              createdBy: req.user.id
            }
          });

          // Subtract stock counter
          await tx.finishedProduct.update({
            where: { id: item.productId },
            data: { currentStock: { decrement: alloc.quantity } }
          });
        }

        const itemSubtotal = data.paymentMode === 'Complimentary' ? 0 : (item.unitPrice - item.discount) * item.quantity;
        const itemCost = Number(prod.totalCost) * item.quantity;
        const itemProfit = itemSubtotal - itemCost;

        totalSubtotal += itemSubtotal;
        totalCost += itemCost;
        totalProfit += itemProfit;

        invoiceItems.push({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: data.paymentMode === 'Complimentary' ? 0 : item.unitPrice,
          discount: data.paymentMode === 'Complimentary' ? 0 : item.discount,
          subtotal: itemSubtotal,
          cost: itemCost,
          profit: itemProfit,
          deliveryDate: new Date()
        });
      }

      // Setup notes
      let finalNotes = data.paymentMode === 'Complimentary' 
        ? `Complimentary Issue. Authorized by Manager PIN. Reason: ${data.complimentaryReason || 'N/A'}. Recipient: ${data.complimentaryIssuedTo || 'N/A'}`
        : data.note || '';

      if (data.paymentMode === 'Split') {
        finalNotes += ` (Split Pay: Cash ₹${data.splitCash || 0}, Digital ₹${data.splitDigital || 0})`;
      }

      if (data.discountReason) {
        finalNotes += ` (Discount Reason: ${data.discountReason})`;
      }

      // Create Customer Order representing POS invoice
      const invoice = await tx.customerOrder.create({
        data: {
          referenceNo,
          customerId: customer.id,
          type: data.deliveryDetails ? 'Sales Order' : 'Invoice',
          deliveryDate: data.deliveryDetails ? new Date(data.deliveryDetails.deliveryDate) : new Date(),
          deliveryAddress: data.deliveryDetails 
            ? `${data.deliveryDetails.deliveryAddress}${data.deliveryDetails.driverName ? ` (Driver: ${data.deliveryDetails.driverName})` : ''}` 
            : 'Walk-In Customer Store Pickup',
          status: data.deliveryDetails ? 'Confirmed' : 'Delivered',
          totalSubtotal,
          totalCost,
          totalProfit,
          internalNote: finalNotes,
          createdBy: req.user.id
        }
      });

      // Save invoice items
      await tx.customerOrderItem.createMany({
        data: invoiceItems.map(it => ({
          orderId: invoice.id,
          productId: it.productId,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          discount: it.discount,
          subtotal: it.subtotal,
          cost: it.cost,
          profit: it.profit,
          deliveryDate: it.deliveryDate
        }))
      });

      // Save delivery log
      await tx.customerOrderDelivery.create({
        data: {
          orderId: invoice.id,
          deliveryDate: new Date(),
          quantity: invoiceItems.reduce((sum, i) => sum + i.quantity, 0),
          status: data.deliveryDetails ? 'Pending' : 'Delivered',
          note: `POS Checkout via ${data.paymentMode}. Paid ₹${data.amountPaid}`
        }
      });

      // Update customer loyalty points using Raw SQL to avoid schema generation locks on active node processes
      if (customer.customerType !== 'DISTRIBUTOR') {
        const pointsEarned = Math.floor(totalSubtotal / 100);
        let netPoints = pointsEarned;
        if (data.loyaltyPointsRedeemed) {
          netPoints -= Number(data.loyaltyPointsRedeemed);
        }
        await tx.$executeRaw`
          UPDATE customers 
          SET loyalty_points = COALESCE(loyalty_points, 0) + ${netPoints}
          WHERE id = ${customer.id}
        `;
      }

      // Log transaction to audit log
      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'CREATE_POS_SALE',
          tableName: 'customer_orders',
          recordId: invoice.id,
          oldValue: undefined,
          newValue: { referenceNo, totalSubtotal, paymentMode: data.paymentMode, amountPaid: data.amountPaid },
          ip: req.ip || '127.0.0.1'
        }
      });

      // Check if discount exceeds set limit (e.g. 5%) and return metadata to notify safely outside transaction
      const originalSub = data.items.reduce((s, item) => s + (item.unitPrice * item.quantity), 0);
      const totalDisc = originalSub - totalSubtotal;
      const discountPercent = originalSub > 0 ? (totalDisc / originalSub) * 100 : 0;

      return {
        id: invoice.id,
        referenceNo,
        customerName: customer.name,
        total: totalSubtotal,
        amountPaid: data.amountPaid,
        balance: Math.max(0, data.amountPaid - totalSubtotal),
        paymentMode: data.paymentMode,
        _discountPercent: discountPercent,
        _totalPieces: invoiceItems.reduce((s, i) => s + i.quantity, 0),
      };
    }, { maxWait: 15000, timeout: 60000 });

    await emitActivityNotification({
      type: 'SALES_INVOICE_CREATED',
      req,
      referenceType: 'SALES_ORDER',
      referenceId: result.id,
      message: result._discountPercent > 5
        ? `POS Bill #${result.referenceNo} created for ${result.customerName} (₹${result.total.toFixed(2)}, ${result._discountPercent.toFixed(1)}% discount).`
        : result.paymentMode === 'Complimentary'
          ? `Complimentary POS Bill #${result.referenceNo} (${result._totalPieces} pcs) created for ${result.customerName}.`
          : `POS Bill #${result.referenceNo} created for ${result.customerName} (₹${result.total.toFixed(2)}).`,
      metadata: { invoiceId: result.id, referenceNo: result.referenceNo, total: result.total, paymentMode: result.paymentMode },
    });

    const { _discountPercent, _totalPieces, ...publicResult } = result;
    res.status(201).json(publicResult);
  } catch (error) {
    if (error instanceof z.ZodError) return res.status(400).json({ error: error.errors });
    res.status(400).json({ error: error.message });
  }
});

// GET /api/sales/customer-loyalty/:customerId - Retrieves raw loyalty points
router.get('/customer-loyalty/:customerId', authenticateToken, async (req, res, next) => {
  try {
    const { customerId } = req.params;
    const result = await prisma.$queryRaw`
      SELECT id, name, COALESCE(loyalty_points, 0) as loyalty_points 
      FROM customers 
      WHERE id = ${customerId}
    `;
    const cust = Array.isArray(result) && result.length > 0 ? result[0] : null;
    if (!cust) return res.status(404).json({ error: 'Customer not found' });
    res.json({
      id: cust.id,
      name: cust.name,
      loyaltyPoints: Number(cust.loyalty_points || 0)
    });
  } catch (e) {
    next(e);
  }
});

// GET /api/sales/check-overdue - Checks credit details for B2B order
router.get('/check-credit/:customerId', authenticateToken, async (req, res, next) => {
  try {
    const { customerId } = req.params;
    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) return res.status(404).json({ error: 'Customer not found' });

    // Find all outstanding credit invoices (CustomerOrder type = Invoice, status != Delivered or unpaid)
    // For this ERP, let's look at all orders where payment is credit and check due dates
    const orders = await prisma.customerOrder.findMany({
      where: {
        customerId,
        type: 'Invoice',
        deletedAt: null,
        status: { notIn: ['Cancelled'] }
      }
    });

    // Compute outstanding amount
    const totalOutstanding = orders.reduce((sum, order) => sum + Number(order.totalSubtotal), 0);
    const creditLimit = Number(customer.creditLimit);
    const limitExceeded = totalOutstanding > creditLimit;

    // Check for overdue payments
    const today = new Date();
    let hasOverdue = false;
    const overdueDetails = [];

    orders.forEach(o => {
      // Calculate due date based on customer's paymentTermsDays
      const dueDate = new Date(o.createdAt);
      dueDate.setDate(dueDate.getDate() + customer.paymentTermsDays);

      if (dueDate < today) {
        hasOverdue = true;
        overdueDetails.push({
          referenceNo: o.referenceNo,
          amount: Number(o.totalSubtotal),
          dueDate
        });
      }
    });

    res.json({
      customerName: customer.name,
      creditLimit,
      totalOutstanding,
      limitExceeded,
      hasOverdue,
      overdueDetails
    });
  } catch (error) {
    next(error);
  }
});

// POST /api/sales/returns - Return / Replacement Sale (Type 4)
router.post('/returns', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SALES_TEAM', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const schema = z.object({
      invoiceNo: z.string().min(1, 'Invoice / Order reference is required'),
      reason: z.string().min(1, 'Return reason is required'),
      refundMethod: z.string().min(1, 'Refund method is required'),
      refundAmount: z.coerce.number().optional(),
      notes: z.string().optional().nullable(),
      items: z.array(z.object({
        productId: z.string().min(1, 'Product ID is required'),
        quantity: z.coerce.number().positive('Quantity must be greater than zero'),
        condition: z.string().min(1).default('Resaleable'),
        unitPrice: z.coerce.number().optional(),
        refundAmount: z.coerce.number().optional()
      })).min(1, 'At least one return item must be provided')
    });

    const data = schema.parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      // Validate original invoice across referenceNo, docNo, or id
      const invoice = await tx.customerOrder.findFirst({
        where: {
          OR: [
            { referenceNo: data.invoiceNo },
            { docNo: data.invoiceNo },
            { id: data.invoiceNo }
          ],
          deletedAt: null
        },
        include: { items: true }
      });
      if (!invoice) throw new Error(`Original invoice ${data.invoiceNo} not found.`);

      const returnNo = await generateReturnReference(tx);

      // Normalize refundMethod for display & consistency
      let normalizedRefundMethod = data.refundMethod;
      if (normalizedRefundMethod === 'Direct Replacement') normalizedRefundMethod = 'Replacement';

      // Create return log
      const salesReturn = await tx.salesReturn.create({
        data: {
          returnNo,
          invoiceId: invoice.id,
          reason: data.reason,
          refundMethod: normalizedRefundMethod,
          refundAmount: data.refundAmount !== undefined ? data.refundAmount : 0,
          notes: data.notes || null,
          status: 'Completed'
        }
      });

      // Process items
      for (const item of data.items) {
        // Log in return items
        await tx.salesReturnItem.create({
          data: {
            returnId: salesReturn.id,
            productId: item.productId,
            quantity: item.quantity,
            condition: item.condition,
            unitPrice: item.unitPrice !== undefined ? item.unitPrice : 0,
            refundAmount: item.refundAmount !== undefined ? item.refundAmount : 0
          }
        });

        // FIFO or Stock adjust
        if (item.condition === 'Resaleable') {
          // Add back to available inventory
          await tx.productStockMovement.create({
            data: {
              productId: item.productId,
              orderId: invoice.id,
              type: 'order_return',
              quantity: item.quantity,
              direction: 1,
              note: `Returned from invoice ${data.invoiceNo} (Resaleable)`,
              createdBy: req.user.id
            }
          });

          await tx.finishedProduct.update({
            where: { id: item.productId },
            data: { currentStock: { increment: item.quantity } }
          });
        } else {
          // Record wastage/loss
          await tx.productWastage.create({
            data: {
              referenceNo: `RW-${returnNo.replace(/\D/g, '') || Date.now().toString().slice(-6)}`,
              productId: item.productId,
              quantity: item.quantity,
              note: `Sales Return ${returnNo} (${item.condition}): ${data.reason}`,
              createdBy: req.user.id,
              date: new Date()
            }
          });

          // Stock movement for damaged/destroy (does not return to sellable inventory)
          await tx.productStockMovement.create({
            data: {
              productId: item.productId,
              orderId: invoice.id,
              type: 'adjustment',
              quantity: item.quantity,
              direction: -1,
              note: `Sales Return ${returnNo} (${item.condition})`,
              createdBy: req.user.id
            }
          });
        }
      }

      // Write audit log
      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'CREATE_SALES_RETURN',
          tableName: 'sales_returns',
          recordId: salesReturn.id,
          oldValue: { invoiceNo: data.invoiceNo },
          newValue: { returnNo, reason: data.reason, refundMethod: normalizedRefundMethod },
          ip: req.ip || '127.0.0.1'
        }
      });

      return salesReturn;
    }, { maxWait: 15000, timeout: 60000 });

    await emitActivityNotification({
      type: 'SALES_RETURN_CREATED',
      req,
      referenceType: 'SALES_RETURN',
      referenceId: result.id,
      message: `Sales Return ${result.returnNo} created for Invoice ${data.invoiceNo}.`,
      metadata: { returnNo: result.returnNo, invoiceNo: data.invoiceNo, reason: data.reason },
    });

    res.status(201).json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const errMsgs = error.issues?.map(i => `${i.path.join('.')}: ${i.message}`).join(', ') || error.message;
      return res.status(400).json({ error: errMsgs });
    }
    res.status(400).json({ error: error.message });
  }
});

// Campaigns Endpoints (Type 3 Seasonal pre-sale campaigns)
router.post('/campaigns', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const schema = z.object({
      name: z.string().min(1),
      productId: z.string().uuid(),
      targetQuantity: z.coerce.number().positive(),
      price: z.coerce.number().positive(),
      minDepositPercent: z.coerce.number().min(0).max(100).default(10),
      startDate: z.string(),
      endDate: z.string()
    });

    const data = schema.parse(req.body);
    const campaign = await prisma.salesCampaign.create({
      data: {
        name: data.name,
        productId: data.productId,
        targetQuantity: data.targetQuantity,
        price: data.price,
        minDepositPercent: data.minDepositPercent,
        startDate: new Date(data.startDate),
        endDate: new Date(data.endDate)
      }
    });

    await emitActivityNotification({
      type: 'SALES_CAMPAIGN_UPDATED',
      req,
      referenceType: 'SALES_CAMPAIGN',
      referenceId: campaign.id,
      message: `Sales Campaign "${campaign.name}" created (Target: ${campaign.targetQuantity}).`,
      metadata: { campaignId: campaign.id, name: campaign.name, targetQuantity: campaign.targetQuantity },
    });

    res.status(201).json(campaign);
  } catch (error) {
    next(error);
  }
});

router.get('/campaigns', authenticateToken, async (req, res, next) => {
  try {
    const campaigns = await prisma.salesCampaign.findMany({
      include: {
        product: true,
        preOrders: true
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json(campaigns);
  } catch (error) {
    next(error);
  }
});

router.post('/campaigns/:campaignId/book', authenticateToken, async (req, res, next) => {
  try {
    const schema = z.object({
      customerName: z.string().min(1),
      quantity: z.coerce.number().positive(),
      depositPaid: z.coerce.number().nonnegative()
    });

    const data = schema.parse(req.body);
    const campaignId = req.params.campaignId;

    const campaign = await prisma.salesCampaign.findUnique({ where: { id: campaignId } });
    if (!campaign) return res.status(404).json({ error: 'Campaign not found' });

    const totalCost = Number(campaign.price) * data.quantity;
    const balanceDue = totalCost - data.depositPaid;

    const preOrder = await prisma.salesCampaignOrder.create({
      data: {
        campaignId,
        customerName: data.customerName,
        quantity: data.quantity,
        depositPaid: data.depositPaid,
        balanceDue,
        status: 'Booked'
      }
    });

    res.status(201).json(preOrder);
  } catch (error) {
    next(error);
  }
});

// Manager Dashboard Reports (Reports List Table)
router.get('/reports/dashboard', authenticateToken, async (req, res, next) => {
  try {
    // 1. Daily Sales Summary
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const todaySales = await prisma.customerOrder.aggregate({
      where: {
        type: 'Invoice',
        createdAt: { gte: startOfToday },
        deletedAt: null
      },
      _sum: { totalSubtotal: true, totalCost: true, totalProfit: true },
      _count: { id: true }
    });

    // 2. Product-wise sales
    const productSales = await prisma.$queryRaw`
      SELECT p.id, p.name, SUM(oi.quantity)::float as qty_sold, SUM(oi.subtotal)::float as revenue
      FROM customer_order_items oi
      JOIN customer_orders o ON oi.order_id = o.id
      JOIN products p ON oi.product_id = p.id
      WHERE o.type = 'Invoice' AND o.deleted_at IS NULL
      GROUP BY p.id, p.name
      ORDER BY revenue DESC
    `;

    // 3. Distributor Outstanding
    const distributorList = await prisma.customer.findMany({
      where: { customerType: 'DISTRIBUTOR', status: 'ACTIVE' }
    });

    const outstandings = [];
    for (const dist of distributorList) {
      const orders = await prisma.customerOrder.aggregate({
        where: {
          customerId: dist.id,
          type: 'Invoice',
          deletedAt: null
        },
        _sum: { totalSubtotal: true }
      });
      const outstandingVal = Number(orders._sum.totalSubtotal || 0);

      outstandings.push({
        id: dist.id,
        name: dist.name,
        creditLimit: Number(dist.creditLimit),
        outstanding: outstandingVal,
        paymentTermsDays: dist.paymentTermsDays
      });
    }

    // 4. Returns summary
    const totalReturns = await prisma.salesReturn.count();

    // 5. Expiry & Aging reports
    const batches = await prisma.productionBatchNew.findMany({
      where: { status: 'qc_passed', deletedAt: null },
      include: { product: true }
    });

    const aging = [];
    const sevenDaysFromNow = new Date();
    sevenDaysFromNow.setDate(sevenDaysFromNow.getDate() + 7);

    batches.forEach(b => {
      const isExpired = b.expiryDate && b.expiryDate < new Date();
      const expiresSoon = b.expiryDate && b.expiryDate >= new Date() && b.expiryDate <= sevenDaysFromNow;
      
      aging.push({
        batchId: b.id,
        referenceNo: b.referenceNo,
        productName: b.product.name,
        qty: Number(b.quantity),
        expiryDate: b.expiryDate,
        isExpired,
        expiresSoon
      });
    });

    res.json({
      dailySales: {
        revenue: Number(todaySales._sum.totalSubtotal || 0),
        cost: Number(todaySales._sum.totalCost || 0),
        profit: Number(todaySales._sum.totalProfit || 0),
        count: todaySales._count.id
      },
      productSales,
      distributors: outstandings,
      totalReturns,
      inventoryAging: aging
    });
  } catch (error) {
    next(error);
  }
});

// Helper to enrich a sales return record with items, calculations, and customer info
const enrichSalesReturn = (ret) => {
  let computedTotalRefund = 0;
  const enrichedItems = (ret.items || []).map(item => {
    const orderItem = ret.order?.items?.find(oi => oi.productId === item.productId);
    const unitPrice = item.unitPrice && Number(item.unitPrice) > 0 
      ? Number(item.unitPrice) 
      : (orderItem ? Number(orderItem.unitPrice || 0) : Number(item.product?.salePrice || 0));
    const gstRate = orderItem ? Number(orderItem.gstRate || 0) : Number(item.product?.cgst || 0) + Number(item.product?.sgst || 0);
    const qty = Number(item.quantity || 0);
    const lineSubtotal = unitPrice * qty;
    const lineTax = lineSubtotal * (gstRate / 100);
    const calculatedLineTotal = lineSubtotal + lineTax;
    const lineTotal = item.refundAmount && Number(item.refundAmount) > 0 
      ? Number(item.refundAmount) 
      : Math.round(calculatedLineTotal * 100) / 100;
    computedTotalRefund += lineTotal;

    return {
      id: item.id,
      productId: item.productId,
      quantity: qty,
      condition: item.condition,
      unitPrice,
      gstRate,
      lineSubtotal: Math.round(lineSubtotal * 100) / 100,
      lineTax: Math.round(lineTax * 100) / 100,
      lineTotal,
      productName: item.product?.name || orderItem?.productName || 'Finished Product',
      productCode: item.product?.code || item.product?.sku || 'N/A',
      uom: orderItem?.uomName || item.product?.unit?.name || 'pcs',
      invoicedQty: orderItem ? Number(orderItem.quantity || 0) : qty
    };
  });

  const finalRefundAmount = ret.refundAmount !== null && ret.refundAmount !== undefined && Number(ret.refundAmount) > 0
    ? Number(ret.refundAmount)
    : Math.round(computedTotalRefund * 100) / 100;

  return {
    id: ret.id,
    returnNo: ret.returnNo,
    invoiceId: ret.invoiceId,
    reason: ret.reason,
    refundMethod: ret.refundMethod,
    refundAmount: finalRefundAmount,
    notes: ret.notes || null,
    status: ret.status || 'Completed',
    createdAt: ret.createdAt,
    items: enrichedItems,
    customerName: ret.order?.customerName || ret.order?.customer?.name || 'Walk-in Customer',
    customerPhone: ret.order?.customerPhone || ret.order?.customer?.phone || 'N/A',
    customerEmail: ret.order?.customer?.email || 'N/A',
    customerAddress: ret.order?.deliveryAddress || ret.order?.customer?.address || 'N/A',
    customerGstin: ret.order?.taxRegNo || ret.order?.customer?.taxRegNo || 'URP',
    invoiceDocNo: ret.order?.docNo || ret.order?.referenceNo || ret.invoiceId,
    invoiceTotal: Number(ret.order?.grandTotal || ret.order?.totalSubtotal || 0),
    invoiceDate: ret.order?.createdAt,
    invoicePaymentStatus: ret.order?.paymentStatus || 'PAID',
    order: ret.order
  };
};

// GET /api/sales/returns - list returns with full details and refund calculation
router.get('/returns', authenticateToken, async (req, res, next) => {
  try {
    const returnsList = await prisma.salesReturn.findMany({
      include: {
        order: {
          include: {
            customer: true,
            items: { include: { product: true } }
          }
        },
        items: {
          include: {
            product: { include: { unit: true } }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const enriched = returnsList.map(enrichSalesReturn);
    res.json(enriched);
  } catch (error) {
    next(error);
  }
});

// GET /api/sales/returns/:id - get single return details
router.get('/returns/:id', authenticateToken, async (req, res, next) => {
  try {
    const { id } = req.params;
    const ret = await prisma.salesReturn.findFirst({
      where: {
        OR: [{ id }, { returnNo: id }]
      },
      include: {
        order: {
          include: {
            customer: true,
            items: { include: { product: true } }
          }
        },
        items: {
          include: {
            product: { include: { unit: true } }
          }
        }
      }
    });

    if (!ret) return res.status(404).json({ error: 'Sales return not found' });
    res.json(enrichSalesReturn(ret));
  } catch (error) {
    next(error);
  }
});

// PATCH /api/sales/returns/:id - edit return details
router.patch('/returns/:id', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SALES_TEAM', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const { id } = req.params;
    const { reason, refundMethod, status, notes, refundAmount } = req.body;

    const existing = await prisma.salesReturn.findUnique({
      where: { id },
      include: { items: true }
    });

    if (!existing) return res.status(404).json({ error: 'Sales return not found' });

    const updateData = {};
    if (reason !== undefined) {
      updateData.reason = notes ? `${reason} (Note: ${notes})` : reason;
    }
    if (refundMethod !== undefined) updateData.refundMethod = refundMethod;
    if (status !== undefined) updateData.status = status;
    if (notes !== undefined) updateData.notes = notes;
    if (refundAmount !== undefined) updateData.refundAmount = Number(refundAmount);

    const updated = await prisma.salesReturn.update({
      where: { id },
      data: updateData,
      include: {
        order: {
          include: {
            customer: true,
            items: { include: { product: true } }
          }
        },
        items: {
          include: {
            product: { include: { unit: true } }
          }
        }
      }
    });

    await prisma.auditLog.create({
      data: {
        userId: req.user.id,
        action: 'UPDATE_SALES_RETURN',
        tableName: 'sales_returns',
        recordId: id,
        oldValue: { reason: existing.reason, refundMethod: existing.refundMethod, status: existing.status, refundAmount: existing.refundAmount },
        newValue: updateData,
        ip: req.ip || '127.0.0.1'
      }
    });

    await emitActivityNotification({
      type: 'SALES_RETURN_UPDATED',
      req,
      referenceType: 'SALES_RETURN',
      referenceId: id,
      message: `Sales Return ${updated.returnNo} updated.`,
      metadata: { returnNo: updated.returnNo, status: updated.status },
    });

    res.json(enrichSalesReturn(updated));
  } catch (error) {
    next(error);
  }
});

// DELETE /api/sales/returns/:id - delete return, reverse stock adjustments & audit
router.delete('/returns/:id', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const { id } = req.params;

    const existing = await prisma.salesReturn.findUnique({
      where: { id },
      include: { items: true, order: true }
    });

    if (!existing) return res.status(404).json({ error: 'Sales return not found' });

    await prisma.$transaction(async (tx) => {
      // Revert stock adjustments for resaleable items
      for (const item of existing.items) {
        if (item.condition === 'Resaleable') {
          // Decrement stock that was added back during return
          await tx.finishedProduct.update({
            where: { id: item.productId },
            data: { currentStock: { decrement: item.quantity } }
          });

          await tx.productStockMovement.create({
            data: {
              productId: item.productId,
              orderId: existing.invoiceId,
              type: 'adjustment',
              quantity: item.quantity,
              direction: -1,
              note: `Reversal of deleted Sales Return ${existing.returnNo}`,
              createdBy: req.user.id
            }
          });
        }
      }

      // Delete items
      await tx.salesReturnItem.deleteMany({
        where: { returnId: id }
      });

      // Delete return record
      await tx.salesReturn.delete({
        where: { id }
      });

      // Write audit log
      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'DELETE_SALES_RETURN',
          tableName: 'sales_returns',
          recordId: id,
          oldValue: { returnNo: existing.returnNo, reason: existing.reason },
          newValue: { deleted: true },
          ip: req.ip || '127.0.0.1'
        }
      });
    });

    await emitActivityNotification({
      type: 'SALES_RETURN_DELETED',
      req,
      referenceType: 'SALES_RETURN',
      referenceId: id,
      message: `Sales Return ${existing.returnNo} deleted and stock adjustments reversed.`,
      metadata: { returnNo: existing.returnNo },
    });

    res.json({ success: true, message: `Sales Return ${existing.returnNo} deleted successfully.` });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
