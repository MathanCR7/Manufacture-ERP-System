const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const prisma = require('../../database/prisma');
const env = require('../../config/env');
const { ensureCustomerPortalSchema } = require('../../database/migrations/ensure_customer_portal_schema');
const cashfreeService = require('./cashfree.service');
const documentSeriesService = require('../../services/documentSeries.service');
const { emitModuleEvent } = require('../../utils/auditAndNotify');

// Non-blocking startup schema check
ensureCustomerPortalSchema().catch((err) => {
  console.warn('[CustomerPortal] Lazy schema init warning:', err.message);
});

const hashPassword = (plain) => {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(plain), salt, 64).toString('hex');
  return `${salt}:${derived}`;
};

const verifyPassword = (plain, stored) => {
  if (!plain || !stored || !stored.includes(':')) return false;
  const [salt, keyHex] = stored.split(':');
  const derived = crypto.scryptSync(String(plain), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
};

const generatePortalToken = () => crypto.randomBytes(24).toString('hex');

const signPortalJwt = (account) => {
  return jwt.sign(
    {
      scope: 'CUSTOMER_PORTAL',
      portalAccountId: account.id,
      customerId: account.customerId,
      username: account.username
    },
    env.JWT_SECRET,
    { expiresIn: '30d' }
  );
};

const generatePortalOrderNumber = async (tx) => {
  const rows = await tx.$queryRawUnsafe(`
    SELECT order_number FROM customer_portal_orders
    WHERE order_number LIKE 'CP-%'
    ORDER BY order_number DESC
    LIMIT 1
  `);
  const last = Array.isArray(rows) && rows[0]?.order_number;
  if (!last) return 'CP-000001';
  const num = parseInt(String(last).split('-')[1] || '0', 10) || 0;
  return `CP-${String(num + 1).padStart(6, '0')}`;
};

const generateErpReferenceNo = async (tx) => {
  const rows = await tx.$queryRawUnsafe(`
    SELECT reference_no FROM customer_orders
    WHERE reference_no LIKE 'CO-%'
    ORDER BY reference_no DESC
    LIMIT 1
  `);
  const last = Array.isArray(rows) && rows[0]?.reference_no;
  if (!last) return 'CO-000001';
  const num = parseInt(String(last).split('-')[1] || '0', 10) || 0;
  return `CO-${String(num + 1).padStart(6, '0')}`;
};

/**
 * Shared pure financial calculator for Customer Portal orders, quotations, and invoices.
 */
function computePortalFinancials({
  items = [],
  packingCharges = 0,
  packingGstRate = 0,
  deliveryCharges = 0,
  deliveryGstRate = 0,
  otherCharges = 0,
  discountAmount = 0,
  isInterState = false,
  manualRoundOff = null
}) {
  let subtotal = 0;
  let itemGstTotal = 0;

  const computedItems = items.map((it) => {
    const qty = Math.max(0.001, Number(it.quantity || 1));
    const unitPrice = Math.max(0, Number(it.unitPrice || 0));
    const discPct = Math.max(0, Math.min(100, Number(it.discountPercent || 0)));
    const gstRate = Math.max(0, Number(it.gstRate ?? 18));

    const gross = qty * unitPrice;
    const discVal = gross * (discPct / 100);
    const taxable = Number((gross - discVal).toFixed(2));
    const itemGst = Number((taxable * (gstRate / 100)).toFixed(2));
    const lineTotal = Number((taxable + itemGst).toFixed(2));

    subtotal += taxable;
    itemGstTotal += itemGst;

    return {
      ...it,
      quantity: qty,
      unitPrice,
      discountPercent: discPct,
      gstRate,
      taxableAmount: taxable,
      gstAmount: itemGst,
      lineTotal
    };
  });

  const extraDiscount = Math.max(0, Number(discountAmount || 0));
  const pkg = Math.max(0, Number(packingCharges || 0));
  const pkgGstRateVal = Math.max(0, Number(packingGstRate || 0));
  const pkgGst = Number((pkg * (pkgGstRateVal / 100)).toFixed(2));

  const del = Math.max(0, Number(deliveryCharges || 0));
  const delGstRateVal = Math.max(0, Number(deliveryGstRate || 0));
  const delGst = Number((del * (delGstRateVal / 100)).toFixed(2));

  const other = Math.max(0, Number(otherCharges || 0));

  const totalGst = Number((itemGstTotal + pkgGst + delGst).toFixed(2));
  const cgstAmount = isInterState ? 0 : Number((totalGst / 2).toFixed(2));
  const sgstAmount = isInterState ? 0 : Number((totalGst - cgstAmount).toFixed(2));
  const igstAmount = isInterState ? totalGst : 0;

  const rawTotal = Math.max(0, subtotal - extraDiscount + totalGst + pkg + del + other);
  const roundOff = manualRoundOff !== null && manualRoundOff !== undefined && manualRoundOff !== ''
    ? Number(Number(manualRoundOff).toFixed(2))
    : Number((Math.round(rawTotal) - rawTotal).toFixed(2));
  const grandTotal = Number(Math.max(0, rawTotal + roundOff).toFixed(2));

  return {
    items: computedItems,
    subtotal: Number(subtotal.toFixed(2)),
    discountAmount: Number(extraDiscount.toFixed(2)),
    gstAmount: totalGst,
    cgstAmount,
    sgstAmount,
    igstAmount,
    packingCharges: Number(pkg.toFixed(2)),
    packingGstRate: pkgGstRateVal,
    deliveryCharges: Number(del.toFixed(2)),
    deliveryGstRate: delGstRateVal,
    otherCharges: Number(other.toFixed(2)),
    isInterState: Boolean(isInterState),
    roundOff,
    grandTotal
  };
}

const buildPortalLoginUrl = (req, token) => {
  const origin = env.FRONTEND_URL || req.headers.origin || 'http://localhost:5173';
  const cleanOrigin = String(origin).split(',')[0].trim().replace(/\/+$/, '');
  return `${cleanOrigin}/customer-portal/login?token=${encodeURIComponent(token)}`;
};

// ============================================================================
// CUSTOMER-SIDE PUBLIC / PORTAL AUTHENTICATED ENDPOINTS
// ============================================================================

async function portalLogin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { username, password, token } = req.body || {};

    let account = null;
    if (token) {
      account = await prisma.customerPortalAccount.findUnique({
        where: { portalToken: String(token).trim() },
        include: { customer: true }
      });
      if (!account) {
        return res.status(401).json({ error: 'Invalid or expired auto-login link.' });
      }
    } else {
      if (!username || !password) {
        return res.status(400).json({ error: 'Username and password are required.' });
      }
      account = await prisma.customerPortalAccount.findUnique({
        where: { username: String(username).trim() },
        include: { customer: true }
      });
      if (!account || !verifyPassword(password, account.passwordHash)) {
        return res.status(401).json({ error: 'Invalid username or password.' });
      }
    }

    if (!account.isActive) {
      return res.status(403).json({ error: 'Your portal account is currently disabled.' });
    }

    await prisma.customerPortalAccount.update({
      where: { id: account.id },
      data: { lastLoginAt: new Date() }
    });

    const jwtToken = signPortalJwt(account);
    res.json({
      token: jwtToken,
      account: {
        id: account.id,
        username: account.username,
        customerId: account.customerId,
        lastLoginAt: new Date().toISOString()
      },
      customer: {
        id: account.customer.id,
        name: account.customer.name,
        email: account.customer.email,
        phone: account.customer.phone,
        address: account.customer.address,
        gstin: account.customer.gstin,
        customerType: account.customer.customerType
      }
    });
  } catch (err) {
    next(err);
  }
}

async function getPortalProfile(req, res, next) {
  try {
    const company = await prisma.companyDetails.findFirst().catch(() => null);
    res.json({
      account: {
        id: req.customerPortal.portalAccountId,
        username: req.customerPortal.username,
        customerId: req.customerPortal.customerId
      },
      customer: req.customerPortal.customer,
      company: company ? {
        companyName: company.companyName,
        phone: company.companyMobile,
        email: company.email,
        address: company.companyAddress,
        gstin: company.companyGstin,
        logoUrl: company.logoUrl
      } : null,
      cashfree: {
        configured: cashfreeService.isCashfreeConfigured(),
        env: env.CASHFREE_ENV || 'SANDBOX'
      }
    });
  } catch (err) {
    next(err);
  }
}

async function getPortalCatalog(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const customerId = req.customerPortal.customerId;
    const {
      search = '',
      categoryId = 'ALL',
      subcategoryId = 'ALL',
      filter = 'all',
      sortBy = 'popular',
      minPrice = '',
      maxPrice = ''
    } = req.query;

    const [products, categories, subcategories, erpOrderItems, portalOrderItems, ratings] = await Promise.all([
      prisma.finishedProduct.findMany({
        where: { deletedAt: null },
        include: {
          category: { select: { id: true, name: true, code: true } },
          subcategory: { select: { id: true, name: true, code: true, categoryId: true } },
          unit: { select: { id: true, name: true, abbreviation: true } }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.productCategory.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { name: 'asc' }
      }),
      prisma.productSubcategory.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { name: 'asc' }
      }),
      prisma.customerOrderItem.groupBy({
        by: ['productId'],
        where: { productId: { not: null } },
        _sum: { quantity: true }
      }).catch(() => []),
      prisma.customerPortalOrderItem.groupBy({
        by: ['productId'],
        _sum: { quantity: true }
      }).catch(() => []),
      prisma.customerProductRating.findMany({
        select: { productId: true, customerId: true, rating: true }
      }).catch(() => [])
    ]);

    const soldMap = {};
    for (const row of erpOrderItems) {
      if (row.productId) {
        soldMap[row.productId] = (soldMap[row.productId] || 0) + Number(row._sum?.quantity || 0);
      }
    }
    for (const row of portalOrderItems) {
      if (row.productId) {
        soldMap[row.productId] = (soldMap[row.productId] || 0) + Number(row._sum?.quantity || 0);
      }
    }

    const ratingStatsMap = {};
    const myRatingMap = {};
    for (const r of ratings) {
      if (!ratingStatsMap[r.productId]) {
        ratingStatsMap[r.productId] = { sum: 0, count: 0 };
      }
      ratingStatsMap[r.productId].sum += Number(r.rating || 5);
      ratingStatsMap[r.productId].count += 1;
      if (r.customerId === customerId) {
        myRatingMap[r.productId] = Number(r.rating || 0);
      }
    }

    let enriched = products.map((p) => {
      const stats = ratingStatsMap[p.id];
      const unitsSold = Number(soldMap[p.id] || 0);
      // Display authentic customer ratings when present; provide clear zero when unrated
      const avgRating = stats && stats.count > 0 ? Number((stats.sum / stats.count).toFixed(1)) : 0;
      const ratingCount = stats?.count || 0;
      const cgst = Number(p.cgst || 0);
      const sgst = Number(p.sgst || 0);
      const igst = Number(p.igst || 0);
      const gstRate = igst > 0 ? igst : (cgst + sgst > 0 ? cgst + sgst : 18);
      const price = Number(p.salePrice || 0);

      return {
        id: p.id,
        code: p.code,
        sku: p.sku,
        name: p.productName || p.name,
        rawName: p.name,
        categoryId: p.categoryId,
        categoryName: p.category?.name || 'Uncategorized',
        subcategoryId: p.subcategoryId,
        subcategoryName: p.subcategory?.name || null,
        unitId: p.unitId,
        uomName: p.unit?.abbreviation || p.unit?.name || 'PCS',
        salePrice: price,
        gstRate,
        cgst,
        sgst,
        igst,
        currentStock: Number(p.currentStock || 0),
        imageUrl: p.imageUrl,
        brand: p.brand,
        description: p.description,
        keyFeatures: p.keyFeatures,
        size: p.size,
        color: p.color,
        weightValue: p.weightValue ? Number(p.weightValue) : null,
        weightUnit: p.weightUnit,
        unitsSold,
        avgRating,
        ratingCount,
        myRating: myRatingMap[p.id] || 0,
        createdAt: p.createdAt
      };
    });

    // Apply optional server-side filters (frontend also filters/sorts interactively without extra latency)
    const term = String(search || '').trim().toLowerCase();
    if (term) {
      enriched = enriched.filter((p) =>
        p.name.toLowerCase().includes(term) ||
        (p.code || '').toLowerCase().includes(term) ||
        (p.sku || '').toLowerCase().includes(term) ||
        (p.categoryName || '').toLowerCase().includes(term) ||
        (p.subcategoryName || '').toLowerCase().includes(term) ||
        (p.brand || '').toLowerCase().includes(term)
      );
    }
    if (categoryId && categoryId !== 'ALL') {
      enriched = enriched.filter((p) => p.categoryId === categoryId);
    }
    if (subcategoryId && subcategoryId !== 'ALL') {
      enriched = enriched.filter((p) => p.subcategoryId === subcategoryId);
    }
    if (minPrice !== '' && !isNaN(Number(minPrice))) {
      enriched = enriched.filter((p) => p.salePrice >= Number(minPrice));
    }
    if (maxPrice !== '' && !isNaN(Number(maxPrice))) {
      enriched = enriched.filter((p) => p.salePrice <= Number(maxPrice));
    }
    if (filter === 'top_selling') {
      enriched = enriched.filter((p) => p.unitsSold > 0).sort((a, b) => b.unitsSold - a.unitsSold);
    } else if (filter === 'top_rated') {
      enriched = enriched.sort((a, b) => (b.avgRating - a.avgRating) || (b.ratingCount - a.ratingCount));
    } else if (filter === 'low_cost') {
      enriched = enriched.sort((a, b) => a.salePrice - b.salePrice);
    } else if (filter === 'in_stock') {
      enriched = enriched.filter((p) => p.currentStock > 0);
    }

    if (sortBy === 'price_asc') enriched.sort((a, b) => a.salePrice - b.salePrice);
    else if (sortBy === 'price_desc') enriched.sort((a, b) => b.salePrice - a.salePrice);
    else if (sortBy === 'rating') enriched.sort((a, b) => (b.avgRating - a.avgRating) || (b.unitsSold - a.unitsSold));
    else if (sortBy === 'popular') enriched.sort((a, b) => (b.unitsSold - a.unitsSold) || (b.avgRating - a.avgRating));
    else if (sortBy === 'name_asc') enriched.sort((a, b) => a.name.localeCompare(b.name));

    res.json({
      products: enriched,
      categories,
      subcategories
    });
  } catch (err) {
    next(err);
  }
}

async function ratePortalProduct(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { productId } = req.params;
    const ratingVal = Math.max(1, Math.min(5, Math.round(Number(req.body?.rating || 5))));
    const review = req.body?.review ? String(req.body.review).trim() : null;

    const saved = await prisma.customerProductRating.upsert({
      where: {
        productId_customerId: {
          productId,
          customerId: req.customerPortal.customerId
        }
      },
      update: { rating: ratingVal, review },
      create: {
        productId,
        customerId: req.customerPortal.customerId,
        rating: ratingVal,
        review
      }
    });

    res.json(saved);
  } catch (err) {
    next(err);
  }
}

async function createPortalOrder(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { items = [], deliveryAddress, customerNote, isInterState = false } = req.body || {};
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Your cart is empty. Please add at least one end product.' });
    }

    const productIds = [...new Set(items.map((i) => i.productId).filter(Boolean))];
    const dbProducts = await prisma.finishedProduct.findMany({
      where: { id: { in: productIds }, deletedAt: null },
      include: { unit: true }
    });
    const prodMap = new Map(dbProducts.map((p) => [p.id, p]));

    const resolvedItems = items.map((it) => {
      const prod = prodMap.get(it.productId);
      if (!prod) {
        throw new Error(`Product ${it.productId} not found.`);
      }
      const cgst = Number(prod.cgst || 0);
      const sgst = Number(prod.sgst || 0);
      const igst = Number(prod.igst || 0);
      const gstRate = igst > 0 ? igst : (cgst + sgst > 0 ? cgst + sgst : 18);

      return {
        productId: prod.id,
        productCode: prod.code,
        productName: prod.productName || prod.name,
        sku: prod.sku || null,
        hsnCode: null,
        uomName: prod.unit?.abbreviation || prod.unit?.name || 'PCS',
        imageUrl: prod.imageUrl || null,
        quantity: Math.max(1, Number(it.quantity || 1)),
        unitPrice: Number(prod.salePrice || 0),
        discountPercent: 0,
        gstRate
      };
    });

    const financials = computePortalFinancials({
      items: resolvedItems,
      packingCharges: 0,
      deliveryCharges: 0,
      isInterState: Boolean(isInterState)
    });

    const created = await prisma.$transaction(async (tx) => {
      const orderNumber = await generatePortalOrderNumber(tx);
      return tx.customerPortalOrder.create({
        data: {
          orderNumber,
          customerId: req.customerPortal.customerId,
          portalAccountId: req.customerPortal.portalAccountId,
          status: 'REQUESTED',
          subtotal: financials.subtotal,
          discountAmount: financials.discountAmount,
          gstAmount: financials.gstAmount,
          cgstAmount: financials.cgstAmount,
          sgstAmount: financials.sgstAmount,
          igstAmount: financials.igstAmount,
          packingCharges: 0,
          deliveryCharges: 0,
          roundOff: financials.roundOff,
          grandTotal: financials.grandTotal,
          paymentStatus: 'UNPAID',
          paidAmount: 0,
          deliveryAddress: deliveryAddress || req.customerPortal.customer?.address || '',
          customerNote: customerNote || '',
          items: {
            create: financials.items.map((it) => ({
              productId: it.productId,
              productCode: it.productCode,
              productName: it.productName,
              sku: it.sku,
              hsnCode: it.hsnCode,
              uomName: it.uomName,
              imageUrl: it.imageUrl,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              discountPercent: it.discountPercent,
              gstRate: it.gstRate,
              taxableAmount: it.taxableAmount,
              gstAmount: it.gstAmount,
              lineTotal: it.lineTotal
            }))
          }
        },
        include: { items: true, customer: true }
      });
    });

    await emitModuleEvent({
      req,
      action: 'CREATE',
      tableName: 'CustomerPortalOrder',
      recordId: created.id,
      newValue: {
        orderNo: created.orderNo,
        customerName: created.customer?.name,
        grandTotal: created.grandTotal,
        status: created.status,
      },
      notificationType: 'CUSTOMER_PORTAL_ORDER_CREATED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: created.id,
      message: `New Customer Portal order ${created.orderNo || created.id} placed by ${created.customer?.name || 'Customer'} (₹${Number(created.grandTotal || 0).toFixed(2)}).`,
      metadata: { orderNo: created.orderNo, customerId: created.customerId, grandTotal: created.grandTotal },
    });

    res.status(201).json(created);
  } catch (err) {
    next(err);
  }
}

async function listMyPortalOrders(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const orders = await prisma.customerPortalOrder.findMany({
      where: { customerId: req.customerPortal.customerId },
      include: {
        items: true,
        customer: { select: { id: true, name: true, email: true, phone: true, gstin: true, address: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json(orders);
  } catch (err) {
    next(err);
  }
}

async function respondToQuotation(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const { action, note } = req.body || {};

    if (!['ACCEPT', 'REJECT'].includes(action)) {
      return res.status(400).json({ error: 'Action must be ACCEPT or REJECT.' });
    }

    const order = await prisma.customerPortalOrder.findFirst({
      where: { id, customerId: req.customerPortal.customerId }
    });
    if (!order) {
      return res.status(404).json({ error: 'Portal order not found.' });
    }
    if (order.status !== 'QUOTATION_SENT') {
      return res.status(400).json({ error: `Quotation cannot be ${action.toLowerCase()}ed from status ${order.status}.` });
    }

    const nextStatus = action === 'ACCEPT' ? 'QUOTATION_ACCEPTED' : 'QUOTATION_REJECTED';
    const updated = await prisma.customerPortalOrder.update({
      where: { id: order.id },
      data: {
        status: nextStatus,
        quotationAcceptedAt: action === 'ACCEPT' ? new Date() : null,
        customerNote: note ? `${order.customerNote ? `${order.customerNote}\n` : ''}[Customer ${action}]: ${note}` : order.customerNote
      },
      include: { items: true }
    });

    if (order.erpQuotationId) {
      await prisma.customerOrder.update({
        where: { id: order.erpQuotationId },
        data: {
          status: action === 'ACCEPT' ? 'Confirmed' : 'Cancelled',
          quotationNote: note ? `Customer ${action}: ${note}` : undefined
        }
      }).catch(() => {});
    }

    await emitModuleEvent({
      req,
      action: `QUOTATION_${action}`,
      tableName: 'CustomerPortalOrder',
      recordId: order.id,
      oldValue: { status: order.status },
      newValue: { status: nextStatus, action, note },
      notificationType: 'CUSTOMER_PORTAL_QUOTATION_RESPONDED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: order.id,
      message: `Customer ${action === 'ACCEPT' ? 'accepted' : 'rejected'} quotation for Portal Order ${updated.orderNo || order.id}.`,
      metadata: { orderNo: updated.orderNo, action, status: nextStatus },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
}

async function initiatePortalPayment(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const { preferredChannel = 'UPI' } = req.body || {};

    const order = await prisma.customerPortalOrder.findFirst({
      where: { id, customerId: req.customerPortal.customerId },
      include: { customer: true }
    });

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    // Strict business rule: Customer can pay ONLY AFTER quotation accepted AND Sales Order raised
    if (!['SALES_ORDER_RAISED', 'DISPATCHED', 'DELIVERED', 'INVOICED'].includes(order.status) || !order.erpSalesOrderId) {
      return res.status(400).json({
        error: 'Payment is locked until you accept the quotation and the seller raises a Sales Order.'
      });
    }

    const total = Number(order.grandTotal || 0);
    const alreadyPaid = Number(order.paidAmount || 0);
    const balanceDue = Number(Math.max(0, total - alreadyPaid).toFixed(2));
    if (balanceDue <= 0 || ['PAID', 'SUCCESS'].includes(order.paymentStatus)) {
      return res.status(400).json({ error: 'This Sales Order is already fully paid.' });
    }

    const cfOrderId = `CF_${order.orderNumber}_${Date.now().toString().slice(-6)}`;
    const origin = String(env.FRONTEND_URL || req.headers.origin || 'http://localhost:5173').split(',')[0].trim().replace(/\/+$/, '');
    const returnUrl = `${origin}/customer-portal/store?cf_order_id={order_id}&portal_order_id=${order.id}`;

    const session = await cashfreeService.createCashfreeOrder({
      orderId: cfOrderId,
      amount: balanceDue,
      customerId: order.customerId,
      customerName: order.customer?.name,
      customerEmail: order.customer?.email,
      customerPhone: order.customer?.phone,
      returnUrl,
      orderNote: `Portal Order ${order.orderNumber} (incl. GST, Packing & Delivery)`
    });

    await prisma.customerPortalOrder.update({
      where: { id: order.id },
      data: {
        paymentStatus: 'PENDING',
        paymentChannel: preferredChannel,
        cashfreeOrderId: session.cashfreeOrderId,
        cashfreePaymentSessionId: session.paymentSessionId,
        paymentMeta: {
          initiatedAt: new Date().toISOString(),
          preferredChannel,
          mode: session.mode,
          payableAmount: balanceDue
        }
      }
    });

    res.json({
      portalOrderId: order.id,
      orderNumber: order.orderNumber,
      payableAmount: balanceDue,
      ...session
    });
  } catch (err) {
    next(err);
  }
}

async function verifyPortalPayment(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const { paymentChannel = 'UPI', paymentReference, simulateOutcome = 'SUCCESS' } = req.body || {};

    const order = await prisma.customerPortalOrder.findFirst({
      where: { id, customerId: req.customerPortal.customerId }
    });
    if (!order) return res.status(404).json({ error: 'Order not found.' });

    if (!order.cashfreeOrderId) {
      return res.status(400).json({ error: 'No Cashfree payment session found for this order.' });
    }

    let isPaid = false;
    let cfPaymentId = null;
    let verifyRaw = null;

    if (cashfreeService.isCashfreeConfigured()) {
      const result = await cashfreeService.verifyCashfreeOrder(order.cashfreeOrderId);
      isPaid = result.paid;
      cfPaymentId = result.cfPaymentId;
      verifyRaw = result.raw;
    } else {
      isPaid = String(simulateOutcome).toUpperCase() === 'SUCCESS';
      cfPaymentId = isPaid ? `CFPAY_SIM_${Date.now()}` : null;
    }

    const total = Number(order.grandTotal || 0);
    const channelLabel = String(paymentChannel || 'UPI').toUpperCase();
    const methodCode = `CASHFREE_${channelLabel}`;

    const updated = await prisma.customerPortalOrder.update({
      where: { id: order.id },
      data: {
        paymentStatus: isPaid ? 'SUCCESS' : 'FAILED',
        paidAmount: isPaid ? total : order.paidAmount,
        paymentMethod: methodCode,
        paymentChannel: channelLabel,
        cashfreePaymentId: cfPaymentId || order.cashfreePaymentId,
        paymentReference: paymentReference || cfPaymentId || order.cashfreeOrderId,
        paidAt: isPaid ? new Date() : null,
        paymentMeta: {
          ...(typeof order.paymentMeta === 'object' && order.paymentMeta ? order.paymentMeta : {}),
          verifiedAt: new Date().toISOString(),
          channel: channelLabel,
          verifiedMode: cashfreeService.isCashfreeConfigured() ? 'CASHFREE_LIVE' : 'CASHFREE_SANDBOX_SIM',
          cfRaw: verifyRaw
        }
      },
      include: { items: true }
    });

    // Sync payment status to linked ERP Sales Order & Invoice (if already raised)
    if (isPaid) {
      const erpSyncIds = [order.erpSalesOrderId, order.erpInvoiceId].filter(Boolean);
      if (erpSyncIds.length > 0) {
        await prisma.customerOrder.updateMany({
          where: { id: { in: erpSyncIds } },
          data: {
            paymentStatus: 'PAID',
            amountPaid: total,
            paymentMode: methodCode
          }
        });
      }
    }

    await emitModuleEvent({
      req,
      action: isPaid ? 'PORTAL_PAYMENT_SUCCESS' : 'PORTAL_PAYMENT_FAILED',
      tableName: 'CustomerPortalOrder',
      recordId: order.id,
      oldValue: { paymentStatus: order.paymentStatus },
      newValue: { paymentStatus: updated.paymentStatus, paidAmount: updated.paidAmount, methodCode, paymentReference: updated.paymentReference },
      notificationType: 'CUSTOMER_PORTAL_PAYMENT_VERIFIED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: order.id,
      message: `Customer Portal payment ${isPaid ? 'verified' : 'failed'} for Order ${updated.orderNo || order.id} (₹${Number(updated.paidAmount || 0).toFixed(2)} via ${channelLabel}).`,
      metadata: { orderNo: updated.orderNo, paymentStatus: updated.paymentStatus, paidAmount: updated.paidAmount },
    });

    res.json({
      success: isPaid,
      order: updated
    });
  } catch (err) {
    next(err);
  }
}

// ============================================================================
// ADMIN ERP MANAGEMENT ENDPOINTS (Protected by ERP authMiddleware + RoleMiddleware)
// ============================================================================

async function listPortalAccountsAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const customers = await prisma.customer.findMany({
      include: {
        portalAccount: true,
        _count: { select: { portalOrders: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const mapped = customers.map((c) => ({
      customerId: c.id,
      name: c.name,
      contactPerson: c.contactPerson,
      email: c.email,
      phone: c.phone,
      address: c.address,
      gstin: c.gstin,
      customerType: c.customerType,
      customerStatus: c.status,
      portalOrdersCount: c._count?.portalOrders || 0,
      portalAccount: c.portalAccount ? {
        id: c.portalAccount.id,
        username: c.portalAccount.username,
        portalToken: c.portalAccount.portalToken,
        loginUrl: buildPortalLoginUrl(req, c.portalAccount.portalToken),
        isActive: c.portalAccount.isActive,
        lastLoginAt: c.portalAccount.lastLoginAt,
        createdAt: c.portalAccount.createdAt
      } : null
    }));

    res.json({
      accounts: mapped,
      cashfree: {
        configured: cashfreeService.isCashfreeConfigured(),
        env: env.CASHFREE_ENV || 'SANDBOX'
      }
    });
  } catch (err) {
    next(err);
  }
}

async function createOrUpdatePortalAccountAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const {
      customerId,
      createNewCustomer = false,
      customerData = {},
      username,
      password,
      regenerateLink = false
    } = req.body || {};

    if (!username || String(username).trim().length < 3) {
      return res.status(400).json({ error: 'Username must be at least 3 characters.' });
    }

    const cleanUsername = String(username).trim();

    let targetCustomerId = customerId;
    if (createNewCustomer || !targetCustomerId) {
      if (!customerData.name || !String(customerData.name).trim()) {
        return res.status(400).json({ error: 'Customer name is required when creating a new customer.' });
      }
      const createdCustomer = await prisma.customer.create({
        data: {
          name: String(customerData.name).trim(),
          contactPerson: customerData.contactPerson || null,
          email: customerData.email || null,
          phone: customerData.phone || null,
          address: customerData.address || null,
          gstin: customerData.gstin || null,
          customerType: customerData.customerType || 'RETAIL',
          addedBy: req.user?.id || null
        }
      });
      targetCustomerId = createdCustomer.id;
    }

    const existingForCustomer = await prisma.customerPortalAccount.findUnique({
      where: { customerId: targetCustomerId }
    });

    const conflictingUsername = await prisma.customerPortalAccount.findFirst({
      where: {
        username: cleanUsername,
        NOT: existingForCustomer ? { id: existingForCustomer.id } : undefined
      }
    });
    if (conflictingUsername) {
      return res.status(409).json({ error: `Username "${cleanUsername}" is already assigned to another customer.` });
    }

    if (!existingForCustomer && (!password || String(password).length < 4)) {
      return res.status(400).json({ error: 'Password (min 4 characters) is required for a new portal account.' });
    }

    let account;
    if (existingForCustomer) {
      const updatePayload = {
        username: cleanUsername,
        isActive: true
      };
      if (password && String(password).trim() !== '') {
        updatePayload.passwordHash = hashPassword(password);
      }
      if (regenerateLink) {
        updatePayload.portalToken = generatePortalToken();
      }
      account = await prisma.customerPortalAccount.update({
        where: { id: existingForCustomer.id },
        data: updatePayload,
        include: { customer: true }
      });
    } else {
      account = await prisma.customerPortalAccount.create({
        data: {
          customerId: targetCustomerId,
          username: cleanUsername,
          passwordHash: hashPassword(password),
          portalToken: generatePortalToken(),
          isActive: true,
          createdBy: req.user?.id || null
        },
        include: { customer: true }
      });
    }

    await emitModuleEvent({
      req,
      action: existingForCustomer ? 'UPDATE' : 'CREATE',
      tableName: 'CustomerPortalAccount',
      recordId: account.id,
      newValue: { customerId: account.customerId, customerName: account.customer.name, username: account.username, isActive: account.isActive },
      notificationType: 'CUSTOMER_PORTAL_ACCOUNT_UPDATED',
      referenceType: 'CUSTOMER_PORTAL_ACCOUNT',
      referenceId: account.id,
      message: `Customer Portal account ${existingForCustomer ? 'updated' : 'created'} for ${account.customer.name} (@${account.username}).`,
      metadata: { customerId: account.customerId, customerName: account.customer.name, username: account.username },
    });

    res.status(existingForCustomer ? 200 : 201).json({
      id: account.id,
      customerId: account.customerId,
      customerName: account.customer.name,
      username: account.username,
      portalToken: account.portalToken,
      loginUrl: buildPortalLoginUrl(req, account.portalToken),
      isActive: account.isActive
    });
  } catch (err) {
    next(err);
  }
}

async function togglePortalAccountAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const { isActive, regenerateLink = false } = req.body || {};

    const existing = await prisma.customerPortalAccount.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'Portal account not found.' });

    const updated = await prisma.customerPortalAccount.update({
      where: { id },
      data: {
        isActive: typeof isActive === 'boolean' ? isActive : !existing.isActive,
        portalToken: regenerateLink ? generatePortalToken() : existing.portalToken
      }
    });

    await emitModuleEvent({
      req,
      action: 'UPDATE',
      tableName: 'CustomerPortalAccount',
      recordId: id,
      oldValue: { isActive: existing.isActive },
      newValue: { isActive: updated.isActive, regenerateLink },
      notificationType: 'CUSTOMER_PORTAL_ACCOUNT_UPDATED',
      referenceType: 'CUSTOMER_PORTAL_ACCOUNT',
      referenceId: id,
      message: `Customer Portal account ${existing.username} ${updated.isActive ? 'activated' : 'deactivated'}.`,
      metadata: { username: existing.username, isActive: updated.isActive },
    });

    res.json({
      ...updated,
      loginUrl: buildPortalLoginUrl(req, updated.portalToken)
    });
  } catch (err) {
    next(err);
  }
}

async function listPortalOrdersAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { status = 'ALL', paymentStatus = 'ALL', search = '' } = req.query;

    const where = {};
    if (status && status !== 'ALL') where.status = status;
    if (paymentStatus && paymentStatus !== 'ALL') {
      if (paymentStatus === 'PAID') {
        where.paymentStatus = { in: ['PAID', 'SUCCESS'] };
      } else {
        where.paymentStatus = paymentStatus;
      }
    }

    const orders = await prisma.customerPortalOrder.findMany({
      where,
      include: {
        customer: { select: { id: true, name: true, email: true, phone: true, gstin: true, address: true } },
        portalAccount: { select: { id: true, username: true } },
        items: true
      },
      orderBy: { createdAt: 'desc' }
    });

    const term = String(search || '').trim().toLowerCase();
    const filtered = term
      ? orders.filter((o) =>
          o.orderNumber.toLowerCase().includes(term) ||
          (o.customer?.name || '').toLowerCase().includes(term) ||
          (o.customer?.phone || '').toLowerCase().includes(term) ||
          (o.portalAccount?.username || '').toLowerCase().includes(term) ||
          (o.paymentReference || '').toLowerCase().includes(term)
        )
      : orders;

    const summary = filtered.reduce(
      (acc, o) => {
        const total = Number(o.grandTotal || 0);
        const paid = Number(o.paidAmount || 0);
        acc.totalOrders += 1;
        acc.totalValue += total;
        acc.totalPaid += paid;
        if (o.status === 'REQUESTED') acc.requestedCount += 1;
        if (o.status === 'QUOTATION_SENT') acc.quotationSentCount += 1;
        if (o.status === 'QUOTATION_ACCEPTED') acc.acceptedCount += 1;
        if (['SALES_ORDER_RAISED', 'DISPATCHED', 'DELIVERED', 'INVOICED'].includes(o.status)) acc.salesOrderCount += 1;
        if (['PAID', 'SUCCESS'].includes(o.paymentStatus)) acc.paidOrdersCount += 1;
        return acc;
      },
      { totalOrders: 0, totalValue: 0, totalPaid: 0, requestedCount: 0, quotationSentCount: 0, acceptedCount: 0, salesOrderCount: 0, paidOrdersCount: 0 }
    );

    res.json({
      orders: filtered,
      summary,
      cashfree: {
        configured: cashfreeService.isCashfreeConfigured(),
        env: env.CASHFREE_ENV || 'SANDBOX'
      }
    });
  } catch (err) {
    next(err);
  }
}

async function sendQuotationAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const {
      items,
      packingCharges = 0,
      packingGstRate = 0,
      deliveryCharges = 0,
      deliveryGstRate = 0,
      otherCharges = 0,
      discountAmount = 0,
      isInterState = false,
      roundOff = null,
      adminQuotationNote = ''
    } = req.body || {};

    const portalOrder = await prisma.customerPortalOrder.findUnique({
      where: { id },
      include: { items: true, customer: true }
    });
    if (!portalOrder) return res.status(404).json({ error: 'Customer portal order not found.' });

    const incomingItems = Array.isArray(items) && items.length > 0 ? items : portalOrder.items;
    const mergedItems = incomingItems.map((it) => {
      const existingItem = portalOrder.items.find((ei) => ei.id === it.id || ei.productId === it.productId);
      return {
        productId: it.productId || existingItem?.productId,
        productCode: existingItem?.productCode || it.productCode || null,
        productName: existingItem?.productName || it.productName || 'Product',
        sku: existingItem?.sku || it.sku || null,
        hsnCode: existingItem?.hsnCode || it.hsnCode || null,
        uomName: existingItem?.uomName || it.uomName || 'PCS',
        imageUrl: existingItem?.imageUrl || it.imageUrl || null,
        quantity: Number(it.quantity ?? existingItem?.quantity ?? 1),
        unitPrice: Number(it.unitPrice ?? existingItem?.unitPrice ?? 0),
        discountPercent: Number(it.discountPercent ?? existingItem?.discountPercent ?? 0),
        gstRate: Number(it.gstRate ?? existingItem?.gstRate ?? 18)
      };
    });

    const financials = computePortalFinancials({
      items: mergedItems,
      packingCharges,
      packingGstRate,
      deliveryCharges,
      deliveryGstRate,
      otherCharges,
      discountAmount,
      isInterState,
      manualRoundOff: roundOff
    });

    const updated = await prisma.$transaction(async (tx) => {
      let erpQuotationId = portalOrder.erpQuotationId;
      const actorId = req.user?.id;

      // Create/update authentic ERP CustomerOrder (Quotation) tagged CUSTOMER_PORTAL
      if (!erpQuotationId && actorId) {
        const referenceNo = await generateErpReferenceNo(tx);
        let docNo = referenceNo;
        try {
          const seq = await documentSeriesService.getNextDocumentNumber('Quotation', tx);
          if (seq?.docNo) docNo = seq.docNo;
        } catch (_) {}

        const erpQuot = await tx.customerOrder.create({
          data: {
            referenceNo,
            docNo,
            documentSeries: 'QUOTATION',
            customerId: portalOrder.customerId,
            type: 'Quotation',
            deliveryDate: new Date(Date.now() + 7 * 86400000),
            deliveryAddress: portalOrder.deliveryAddress,
            quotationNote: adminQuotationNote || `Customer Portal Quotation (${portalOrder.orderNumber})`,
            status: 'Quotation',
            orderMode: 'CUSTOMER_PORTAL',
            orderSource: 'CUSTOMER_PORTAL',
            customerName: portalOrder.customer?.name,
            customerPhone: portalOrder.customer?.phone,
            totalSubtotal: financials.subtotal,
            discountValue: financials.discountAmount,
            packingCharges: financials.packingCharges,
            packingGst: financials.packingGstRate > 0,
            freight: financials.deliveryCharges,
            freightGst: financials.deliveryGstRate > 0,
            otherCharges: financials.otherCharges,
            collectTax: financials.gstAmount > 0,
            taxType: financials.isInterState ? 'IGST' : 'CGST_SGST',
            cgst: financials.cgstAmount,
            sgst: financials.sgstAmount,
            igst: financials.igstAmount,
            roundOff: financials.roundOff,
            grandTotal: financials.grandTotal,
            paymentStatus: 'UNPAID',
            amountPaid: 0,
            createdBy: actorId,
            items: {
              create: financials.items.map((it) => ({
                productId: it.productId,
                productName: it.productName,
                hsnCode: it.hsnCode,
                uomName: it.uomName,
                itemType: 'PRODUCT',
                quantity: it.quantity,
                unitPrice: it.unitPrice,
                discount: Number(((it.quantity * it.unitPrice) * (it.discountPercent / 100)).toFixed(2)),
                discountPercent: it.discountPercent,
                gstRate: it.gstRate,
                subtotal: it.taxableAmount,
                cost: 0,
                profit: it.taxableAmount,
                deliveryDate: new Date(Date.now() + 7 * 86400000)
              }))
            }
          }
        });
        erpQuotationId = erpQuot.id;
      } else if (erpQuotationId) {
        await tx.customerOrder.update({
          where: { id: erpQuotationId },
          data: {
            totalSubtotal: financials.subtotal,
            discountValue: financials.discountAmount,
            packingCharges: financials.packingCharges,
            packingGst: financials.packingGstRate > 0,
            freight: financials.deliveryCharges,
            freightGst: financials.deliveryGstRate > 0,
            otherCharges: financials.otherCharges,
            cgst: financials.cgstAmount,
            sgst: financials.sgstAmount,
            igst: financials.igstAmount,
            roundOff: financials.roundOff,
            grandTotal: financials.grandTotal,
            quotationNote: adminQuotationNote || undefined
          }
        });
      }

      await tx.customerPortalOrderItem.deleteMany({ where: { portalOrderId: portalOrder.id } });

      return tx.customerPortalOrder.update({
        where: { id: portalOrder.id },
        data: {
          status: 'QUOTATION_SENT',
          erpQuotationId,
          subtotal: financials.subtotal,
          discountAmount: financials.discountAmount,
          gstAmount: financials.gstAmount,
          cgstAmount: financials.cgstAmount,
          sgstAmount: financials.sgstAmount,
          igstAmount: financials.igstAmount,
          packingCharges: financials.packingCharges,
          packingGstRate: financials.packingGstRate,
          deliveryCharges: financials.deliveryCharges,
          deliveryGstRate: financials.deliveryGstRate,
          otherCharges: financials.otherCharges,
          isInterState: financials.isInterState,
          roundOff: financials.roundOff,
          grandTotal: financials.grandTotal,
          adminQuotationNote: adminQuotationNote || portalOrder.adminQuotationNote,
          quotationSentAt: new Date(),
          items: {
            create: financials.items.map((it) => ({
              productId: it.productId,
              productCode: it.productCode,
              productName: it.productName,
              sku: it.sku,
              hsnCode: it.hsnCode,
              uomName: it.uomName,
              imageUrl: it.imageUrl,
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              discountPercent: it.discountPercent,
              gstRate: it.gstRate,
              taxableAmount: it.taxableAmount,
              gstAmount: it.gstAmount,
              lineTotal: it.lineTotal
            }))
          }
        },
        include: { items: true, customer: true }
      });
    });

    await emitModuleEvent({
      req,
      action: 'SEND_PORTAL_QUOTATION',
      tableName: 'CustomerPortalOrder',
      recordId: updated.id,
      newValue: { orderNo: updated.orderNo, status: updated.status, grandTotal: updated.grandTotal },
      notificationType: 'CUSTOMER_PORTAL_QUOTATION_SENT',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: updated.id,
      message: `Quotation sent for Portal Order ${updated.orderNo || updated.id} (₹${Number(updated.grandTotal || 0).toFixed(2)}).`,
      metadata: { orderNo: updated.orderNo, grandTotal: updated.grandTotal },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
}

async function convertToSalesOrderAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;

    const portalOrder = await prisma.customerPortalOrder.findUnique({
      where: { id },
      include: { items: true, customer: true }
    });
    if (!portalOrder) return res.status(404).json({ error: 'Customer portal order not found.' });

    if (portalOrder.erpSalesOrderId && ['SALES_ORDER_RAISED', 'DISPATCHED', 'DELIVERED', 'INVOICED'].includes(portalOrder.status)) {
      return res.status(400).json({ error: 'Sales Order has already been raised for this portal order.' });
    }
    if (portalOrder.status !== 'QUOTATION_ACCEPTED') {
      return res.status(400).json({
        error: 'Sales Order can only be raised after the customer accepts the quotation.'
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const referenceNo = await generateErpReferenceNo(tx);
      let docNo = referenceNo;
      try {
        const seq = await documentSeriesService.getNextDocumentNumber('Sales Order', tx);
        if (seq?.docNo) docNo = seq.docNo;
      } catch (_) {}

      const salesOrder = await tx.customerOrder.create({
        data: {
          referenceNo,
          docNo,
          documentSeries: 'SALES_ORDER',
          sourceOrderId: portalOrder.erpQuotationId || null,
          customerId: portalOrder.customerId,
          type: 'Sales Order',
          deliveryDate: new Date(Date.now() + 5 * 86400000),
          deliveryAddress: portalOrder.deliveryAddress,
          quotationNote: portalOrder.adminQuotationNote || `Portal SO for ${portalOrder.orderNumber}`,
          internalNote: `Customer Portal Order #${portalOrder.orderNumber}`,
          status: 'Confirmed',
          orderMode: 'CUSTOMER_PORTAL',
          orderSource: 'CUSTOMER_PORTAL',
          customerName: portalOrder.customer?.name,
          customerPhone: portalOrder.customer?.phone,
          totalSubtotal: portalOrder.subtotal,
          discountValue: portalOrder.discountAmount,
          packingCharges: portalOrder.packingCharges,
          packingGst: Number(portalOrder.packingGstRate || 0) > 0,
          freight: portalOrder.deliveryCharges,
          freightGst: Number(portalOrder.deliveryGstRate || 0) > 0,
          otherCharges: portalOrder.otherCharges,
          collectTax: Number(portalOrder.gstAmount || 0) > 0,
          taxType: portalOrder.isInterState ? 'IGST' : 'CGST_SGST',
          cgst: portalOrder.cgstAmount,
          sgst: portalOrder.sgstAmount,
          igst: portalOrder.igstAmount,
          roundOff: portalOrder.roundOff,
          grandTotal: portalOrder.grandTotal,
          paymentStatus: ['PAID', 'SUCCESS'].includes(portalOrder.paymentStatus) ? 'PAID' : 'UNPAID',
          amountPaid: portalOrder.paidAmount,
          createdBy: req.user.id,
          items: {
            create: portalOrder.items.map((it) => ({
              productId: it.productId,
              productName: it.productName,
              hsnCode: it.hsnCode,
              uomName: it.uomName,
              itemType: 'PRODUCT',
              quantity: it.quantity,
              unitPrice: it.unitPrice,
              discount: Number(((Number(it.quantity) * Number(it.unitPrice)) * (Number(it.discountPercent) / 100)).toFixed(2)),
              discountPercent: it.discountPercent,
              gstRate: it.gstRate,
              subtotal: it.taxableAmount,
              cost: 0,
              profit: it.taxableAmount,
              deliveryDate: new Date(Date.now() + 5 * 86400000)
            }))
          }
        }
      });

      if (portalOrder.erpQuotationId) {
        await tx.customerOrder.update({
          where: { id: portalOrder.erpQuotationId },
          data: { status: 'Converted' }
        }).catch(() => {});
      }

      return tx.customerPortalOrder.update({
        where: { id: portalOrder.id },
        data: {
          status: 'SALES_ORDER_RAISED',
          erpSalesOrderId: salesOrder.id,
          salesOrderRaisedAt: new Date()
        },
        include: { items: true, customer: true }
      });
    });

    await emitModuleEvent({
      req,
      action: 'CONVERT_TO_SALES_ORDER',
      tableName: 'CustomerPortalOrder',
      recordId: updated.id,
      newValue: { orderNo: updated.orderNo, status: updated.status, erpSalesOrderId: updated.erpSalesOrderId },
      notificationType: 'CUSTOMER_PORTAL_ORDER_CONVERTED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: updated.id,
      message: `Portal Order ${updated.orderNo || updated.id} converted to ERP Sales Order.`,
      metadata: { orderNo: updated.orderNo, erpSalesOrderId: updated.erpSalesOrderId },
    });

    res.status(201).json(updated);
  } catch (err) {
    next(err);
  }
}

async function updateManualPaymentAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const {
      paymentStatus = 'PAID',
      paidAmount,
      paymentMethod = 'UPI',
      paymentChannel = 'MANUAL',
      paymentReference = '',
      note = ''
    } = req.body || {};

    const portalOrder = await prisma.customerPortalOrder.findUnique({ where: { id } });
    if (!portalOrder) return res.status(404).json({ error: 'Order not found.' });

    const total = Number(portalOrder.grandTotal || 0);
    const normalizedStatus = String(paymentStatus).toUpperCase();
    const isPaid = ['PAID', 'SUCCESS'].includes(normalizedStatus);
    const nextPaidAmount = paidAmount !== undefined && paidAmount !== ''
      ? Number(paidAmount)
      : (isPaid ? total : (normalizedStatus === 'UNPAID' || normalizedStatus === 'FAILED' ? 0 : Number(portalOrder.paidAmount || 0)));

    const updated = await prisma.customerPortalOrder.update({
      where: { id },
      data: {
        paymentStatus: normalizedStatus,
        paidAmount: nextPaidAmount,
        paymentMethod,
        paymentChannel,
        paymentReference: paymentReference || portalOrder.paymentReference,
        paidAt: isPaid ? (portalOrder.paidAt || new Date()) : null,
        paymentMeta: {
          ...(typeof portalOrder.paymentMeta === 'object' && portalOrder.paymentMeta ? portalOrder.paymentMeta : {}),
          manualUpdatedAt: new Date().toISOString(),
          manualUpdatedBy: req.user?.name || req.user?.id,
          manualNote: note
        }
      },
      include: { items: true, customer: true }
    });

    const erpSyncIds = [portalOrder.erpSalesOrderId, portalOrder.erpInvoiceId].filter(Boolean);
    if (erpSyncIds.length > 0) {
      await prisma.customerOrder.updateMany({
        where: { id: { in: erpSyncIds } },
        data: {
          paymentStatus: isPaid ? 'PAID' : (normalizedStatus === 'PARTIAL' ? 'PARTIALLY_PAID' : 'UNPAID'),
          amountPaid: nextPaidAmount,
          paymentMode: paymentMethod
        }
      });
    }

    await emitModuleEvent({
      req,
      action: 'MANUAL_PORTAL_PAYMENT_UPDATE',
      tableName: 'CustomerPortalOrder',
      recordId: id,
      oldValue: { paymentStatus: portalOrder.paymentStatus, paidAmount: portalOrder.paidAmount },
      newValue: { paymentStatus: updated.paymentStatus, paidAmount: updated.paidAmount, paymentMethod },
      notificationType: 'CUSTOMER_PORTAL_PAYMENT_VERIFIED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: id,
      message: `Portal Order ${updated.orderNo || id} manual payment marked ${updated.paymentStatus} (₹${Number(updated.paidAmount || 0).toFixed(2)}).`,
      metadata: { orderNo: updated.orderNo, paymentStatus: updated.paymentStatus, paidAmount: updated.paidAmount },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
}

async function updatePortalOrderStatusAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const { status } = req.body || {};
    const allowed = ['DISPATCHED', 'DELIVERED', 'CANCELLED', 'SALES_ORDER_RAISED'];
    if (!allowed.includes(status)) {
      return res.status(400).json({ error: `Invalid status transition: ${status}` });
    }

    const portalOrder = await prisma.customerPortalOrder.findUnique({ where: { id } });
    if (!portalOrder) return res.status(404).json({ error: 'Order not found.' });

    const data = { status };
    if (status === 'DELIVERED') data.deliveredAt = new Date();

    const updated = await prisma.customerPortalOrder.update({
      where: { id },
      data,
      include: { items: true, customer: true }
    });

    if (portalOrder.erpSalesOrderId) {
      const erpStatus = status === 'DELIVERED'
        ? 'Delivered'
        : (status === 'DISPATCHED' ? 'Ready for Shipment' : (status === 'CANCELLED' ? 'Cancelled' : 'Confirmed'));
      await prisma.customerOrder.update({
        where: { id: portalOrder.erpSalesOrderId },
        data: { status: erpStatus }
      }).catch(() => {});
    }

    await emitModuleEvent({
      req,
      action: 'PORTAL_ORDER_STATUS_CHANGE',
      tableName: 'CustomerPortalOrder',
      recordId: id,
      oldValue: { status: portalOrder.status },
      newValue: { status },
      notificationType: 'CUSTOMER_PORTAL_STATUS_UPDATED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: id,
      message: `Portal Order ${updated.orderNo || id} status changed to ${status}.`,
      metadata: { orderNo: updated.orderNo, status },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
}

async function raiseInvoiceAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;

    const portalOrder = await prisma.customerPortalOrder.findUnique({
      where: { id },
      include: { items: true, customer: true }
    });
    if (!portalOrder) return res.status(404).json({ error: 'Order not found.' });
    if (portalOrder.erpInvoiceId) {
      return res.status(400).json({ error: 'Tax Invoice has already been raised for this order.' });
    }
    if (!portalOrder.erpSalesOrderId) {
      return res.status(400).json({ error: 'Please convert the accepted quotation to a Sales Order first.' });
    }

    const isPaid = ['PAID', 'SUCCESS'].includes(portalOrder.paymentStatus);

    const updated = await prisma.$transaction(async (tx) => {
      const referenceNo = await generateErpReferenceNo(tx);
      let docNo = referenceNo;
      try {
        const seq = await documentSeriesService.getNextDocumentNumber('Invoice', tx);
        if (seq?.docNo) docNo = seq.docNo;
      } catch (_) {}

      const erpInvoice = await tx.customerOrder.create({
        data: {
          referenceNo,
          docNo,
          documentSeries: 'INVOICE',
          sourceOrderId: portalOrder.erpSalesOrderId,
          customerId: portalOrder.customerId,
          type: 'Invoice',
          deliveryDate: portalOrder.deliveredAt || new Date(),
          deliveryAddress: portalOrder.deliveryAddress,
          quotationNote: `Tax Invoice for Customer Portal Order ${portalOrder.orderNumber}`,
          internalNote: `Customer Side Portal Order (${portalOrder.orderNumber})`,
          status: 'Delivered',
          orderMode: 'CUSTOMER_PORTAL',
          orderSource: 'CUSTOMER_PORTAL',
          customerName: portalOrder.customer?.name,
          customerPhone: portalOrder.customer?.phone,
          totalSubtotal: portalOrder.subtotal,
          discountValue: portalOrder.discountAmount,
          packingCharges: portalOrder.packingCharges,
          packingGst: Number(portalOrder.packingGstRate || 0) > 0,
          freight: portalOrder.deliveryCharges,
          freightGst: Number(portalOrder.deliveryGstRate || 0) > 0,
          otherCharges: portalOrder.otherCharges,
          collectTax: Number(portalOrder.gstAmount || 0) > 0,
          taxType: portalOrder.isInterState ? 'IGST' : 'CGST_SGST',
          cgst: portalOrder.cgstAmount,
          sgst: portalOrder.sgstAmount,
          igst: portalOrder.igstAmount,
          roundOff: portalOrder.roundOff,
          grandTotal: portalOrder.grandTotal,
          paymentStatus: isPaid ? 'PAID' : 'UNPAID',
          amountPaid: portalOrder.paidAmount,
          paymentMode: portalOrder.paymentMethod,
          createdBy: req.user.id,
          items: {
            create: portalOrder.items.map((it) => ({
              productId: it.productId,
              productName: it.productName,
              hsnCode: it.hsnCode,
              uomName: it.uomName,
              itemType: 'PRODUCT',
              quantity: it.quantity,
              invoicedQty: it.quantity,
              unitPrice: it.unitPrice,
              discount: Number(((Number(it.quantity) * Number(it.unitPrice)) * (Number(it.discountPercent) / 100)).toFixed(2)),
              discountPercent: it.discountPercent,
              gstRate: it.gstRate,
              subtotal: it.taxableAmount,
              cost: 0,
              profit: it.taxableAmount,
              deliveryDate: portalOrder.deliveredAt || new Date()
            }))
          }
        }
      });

      await tx.customerOrder.update({
        where: { id: portalOrder.erpSalesOrderId },
        data: { status: 'Delivered' }
      }).catch(() => {});

      return tx.customerPortalOrder.update({
        where: { id: portalOrder.id },
        data: {
          status: 'INVOICED',
          erpInvoiceId: erpInvoice.id,
          deliveredAt: portalOrder.deliveredAt || new Date(),
          invoicedAt: new Date()
        },
        include: { items: true, customer: true }
      });
    });

    await emitModuleEvent({
      req,
      action: 'RAISE_PORTAL_INVOICE',
      tableName: 'CustomerPortalOrder',
      recordId: updated.id,
      newValue: { orderNo: updated.orderNo, status: updated.status, erpInvoiceId: updated.erpInvoiceId },
      notificationType: 'CUSTOMER_PORTAL_INVOICE_RAISED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: updated.id,
      message: `Invoice raised for Customer Portal Order ${updated.orderNo || updated.id}.`,
      metadata: { orderNo: updated.orderNo, erpInvoiceId: updated.erpInvoiceId },
    });

    res.status(201).json(updated);
  } catch (err) {
    next(err);
  }
}

async function getPortalOrderAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const order = await prisma.customerPortalOrder.findUnique({
      where: { id },
      include: {
        customer: { select: { id: true, name: true, email: true, phone: true, gstin: true, address: true, customerType: true } },
        portalAccount: { select: { id: true, username: true } },
        items: {
          include: {
            product: { select: { id: true, code: true, name: true, productName: true, sku: true, salePrice: true, cgst: true, sgst: true, igst: true, unitId: true } }
          }
        }
      }
    });
    if (!order) return res.status(404).json({ error: 'Customer portal order not found.' });
    res.json(order);
  } catch (err) {
    next(err);
  }
}

async function syncFromSalesOrderAdmin(req, res, next) {
  try {
    await ensureCustomerPortalSchema();
    const { id } = req.params;
    const {
      erpOrderId,
      orderMode = 'QUOTATION',
      subtotal,
      discountAmount = 0,
      cgstAmount = 0,
      sgstAmount = 0,
      igstAmount = 0,
      totalTax,
      packingCharges = 0,
      packingGstRate = 0,
      deliveryCharges = 0,
      deliveryGstRate = 0,
      otherCharges = 0,
      isInterState = false,
      roundOff = 0,
      grandTotal,
      adminQuotationNote,
      items
    } = req.body || {};

    const portalOrder = await prisma.customerPortalOrder.findUnique({
      where: { id },
      include: { items: true }
    });
    if (!portalOrder) return res.status(404).json({ error: 'Customer portal order not found.' });

    const mode = String(orderMode || 'QUOTATION').toUpperCase();
    const gstSum = totalTax !== undefined
      ? Number(totalTax)
      : Number(cgstAmount || 0) + Number(sgstAmount || 0) + Number(igstAmount || 0);

    const updated = await prisma.$transaction(async (tx) => {
      if (erpOrderId) {
        const isPortalPaid = ['PAID', 'SUCCESS'].includes(String(portalOrder.paymentStatus || '').toUpperCase());
        const portalPaidAmt = Number(portalOrder.paidAmount || 0);
        const erpUpdateData = { orderSource: 'CUSTOMER_PORTAL' };
        if (isPortalPaid || portalPaidAmt > 0) {
          const finalTotal = Number(grandTotal !== undefined ? grandTotal : portalOrder.grandTotal || 0);
          erpUpdateData.paymentStatus = isPortalPaid ? 'PAID' : 'PARTIALLY_PAID';
          erpUpdateData.amountPaid = portalPaidAmt > 0 ? portalPaidAmt : finalTotal;
          erpUpdateData.paymentTerms = isPortalPaid ? 'PAID' : 'Advance Received';
          erpUpdateData.paymentMode = portalOrder.paymentMethod || portalOrder.paymentChannel || 'Cashfree';
        }
        await tx.customerOrder.update({
          where: { id: erpOrderId },
          data: erpUpdateData
        }).catch(() => {});
      }

      if (mode === 'STANDARD' && portalOrder.erpQuotationId) {
        await tx.customerOrder.update({
          where: { id: portalOrder.erpQuotationId },
          data: { status: 'Converted', orderSource: 'CUSTOMER_PORTAL' }
        }).catch(() => {});
      } else if (mode === 'INVOICE' && portalOrder.erpSalesOrderId) {
        await tx.customerOrder.update({
          where: { id: portalOrder.erpSalesOrderId },
          data: { status: 'Invoiced', orderSource: 'CUSTOMER_PORTAL' }
        }).catch(() => {});
      }

      if (Array.isArray(items) && items.length > 0) {
        await tx.customerPortalOrderItem.deleteMany({ where: { portalOrderId: id } });
        const validProductItems = items.filter((it) => it.productId);
        if (validProductItems.length > 0) {
          await tx.customerPortalOrderItem.createMany({
            data: validProductItems.map((it) => {
              const existingItem = portalOrder.items.find((ei) => ei.productId === it.productId);
              const qty = Math.max(0.001, Number(it.quantity || 1));
              const unitPrice = Math.max(0, Number(it.unitPrice || 0));
              const discPct = Math.max(0, Number(it.discountPercent || 0));
              const gstRate = Math.max(0, Number(it.gstRate ?? 0));
              const taxable = Number((qty * unitPrice * (1 - discPct / 100)).toFixed(2));
              const gstAmt = Number((taxable * (gstRate / 100)).toFixed(2));
              return {
                portalOrderId: id,
                productId: it.productId,
                productCode: it.productCode || existingItem?.productCode || null,
                productName: it.productName || existingItem?.productName || 'Product',
                sku: existingItem?.sku || null,
                hsnCode: it.hsnCode || existingItem?.hsnCode || null,
                uomName: it.uomName || existingItem?.uomName || 'pcs',
                imageUrl: existingItem?.imageUrl || null,
                quantity: qty,
                unitPrice,
                discountPercent: discPct,
                gstRate,
                taxableAmount: taxable,
                gstAmount: gstAmt,
                lineTotal: Number((taxable + gstAmt).toFixed(2))
              };
            })
          });
        }
      }

      const nextData = {
        subtotal: subtotal !== undefined ? Number(subtotal) : portalOrder.subtotal,
        discountAmount: Number(discountAmount || 0),
        cgstAmount: Number(cgstAmount || 0),
        sgstAmount: Number(sgstAmount || 0),
        igstAmount: Number(igstAmount || 0),
        gstAmount: gstSum,
        packingCharges: Number(packingCharges || 0),
        packingGstRate: Number(packingGstRate || 0),
        deliveryCharges: Number(deliveryCharges || 0),
        deliveryGstRate: Number(deliveryGstRate || 0),
        otherCharges: Number(otherCharges || 0),
        isInterState: Boolean(isInterState),
        roundOff: Number(roundOff || 0),
        grandTotal: grandTotal !== undefined ? Number(grandTotal) : portalOrder.grandTotal,
        adminQuotationNote: adminQuotationNote !== undefined ? adminQuotationNote : portalOrder.adminQuotationNote
      };

      if (mode === 'QUOTATION') {
        nextData.status = 'QUOTATION_SENT';
        if (erpOrderId) nextData.erpQuotationId = erpOrderId;
        nextData.quotationSentAt = new Date();
      } else if (mode === 'STANDARD' || mode === 'SALES_ORDER') {
        nextData.status = 'SALES_ORDER_RAISED';
        if (erpOrderId) nextData.erpSalesOrderId = erpOrderId;
        nextData.salesOrderRaisedAt = new Date();
      } else if (mode === 'INVOICE') {
        nextData.status = 'INVOICED';
        if (erpOrderId) nextData.erpInvoiceId = erpOrderId;
        nextData.deliveredAt = portalOrder.deliveredAt || new Date();
        nextData.invoicedAt = new Date();
      }

      return tx.customerPortalOrder.update({
        where: { id },
        data: nextData,
        include: { items: true, customer: true }
      });
    });

    await emitModuleEvent({
      req,
      action: 'SYNC_PORTAL_FROM_ERP',
      tableName: 'CustomerPortalOrder',
      recordId: updated.id,
      newValue: { orderNo: updated.orderNo, status: updated.status, grandTotal: updated.grandTotal, erpOrderId },
      notificationType: 'CUSTOMER_PORTAL_STATUS_UPDATED',
      referenceType: 'CUSTOMER_PORTAL',
      referenceId: updated.id,
      message: `Portal Order ${updated.orderNo || updated.id} synced from ERP (${updated.status}).`,
      metadata: { orderNo: updated.orderNo, erpOrderId, status: updated.status },
    });

    res.json(updated);
  } catch (err) {
    next(err);
  }
}

module.exports = {
  // Customer Portal Endpoints
  portalLogin,
  getPortalProfile,
  getPortalCatalog,
  ratePortalProduct,
  createPortalOrder,
  listMyPortalOrders,
  respondToQuotation,
  initiatePortalPayment,
  verifyPortalPayment,

  // Admin ERP Endpoints
  listPortalAccountsAdmin,
  createOrUpdatePortalAccountAdmin,
  togglePortalAccountAdmin,
  listPortalOrdersAdmin,
  getPortalOrderAdmin,
  syncFromSalesOrderAdmin,
  sendQuotationAdmin,
  convertToSalesOrderAdmin,
  updateManualPaymentAdmin,
  updatePortalOrderStatusAdmin,
  raiseInvoiceAdmin
};
