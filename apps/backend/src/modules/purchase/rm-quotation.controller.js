const crypto = require('crypto');
const prisma = require('../../database/prisma');
const { sendRMQuotationRequestEmail, sendRMQuotationResponseAlert } = require('../../utils/communication');
const { filterAndRankFuzzy } = require('../../utils/smartFuzzyMatch');
const { getTaxSettingsData } = require('../setup/tax.controller');
const { sanitizeEmailValue } = require('../../utils/emailSanitize');
const {
  resolvePublicBaseUrl,
  buildRMQuotationEmailContent,
  summarizeSupplierEmailDelivery,
  summarizeQuotationEmailDelivery,
} = require('../../utils/rmQuotationEmailTemplate');

/**
 * Enrich quotations & their supplier rows with live email delivery status, timestamps, and SMTP ack metadata.
 */
const enrichQuotationsWithEmailLogs = async (quotations = []) => {
  if (!Array.isArray(quotations) || quotations.length === 0) return [];
  const docNos = [...new Set(quotations.map((q) => q.quotationNo).filter(Boolean))];
  const logs = docNos.length > 0
    ? await prisma.communicationLog.findMany({
        where: {
          documentType: 'RM_QUOTATION',
          documentNo: { in: docNos },
          channel: 'EMAIL',
        },
        orderBy: { createdAt: 'desc' },
      })
    : [];

  const logsByDocNo = new Map();
  for (const log of logs) {
    if (!logsByDocNo.has(log.documentNo)) logsByDocNo.set(log.documentNo, []);
    logsByDocNo.get(log.documentNo).push(log);
  }

  return quotations.map((q) => {
    const qLogs = logsByDocNo.get(q.quotationNo) || [];
    const enrichedSuppliers = (Array.isArray(q.suppliers) ? q.suppliers : []).map((supRow) => ({
      ...supRow,
      emailDelivery: summarizeSupplierEmailDelivery(supRow, qLogs),
    }));
    const emailSummary = summarizeQuotationEmailDelivery(enrichedSuppliers);
    return {
      ...q,
      suppliers: enrichedSuppliers,
      emailSummary,
    };
  });
};

const emailRateLimiter = {
  limits: new Map(),
  check(userId, id, cooldownHours) {
    const now = Date.now();
    const COOLDOWN_MS = cooldownHours * 60 * 60 * 1000;
    const pqKey = `pq_${id}`;
    if (this.limits.has(pqKey)) {
      const timeSince = now - this.limits.get(pqKey);
      if (timeSince < COOLDOWN_MS) {
        return { allowed: false, remainingMs: COOLDOWN_MS - timeSince };
      }
    }
    const userKey = `user_${userId}_pq_${id}`;
    if (this.limits.has(userKey)) {
      const timeSince = now - this.limits.get(userKey);
      if (timeSince < COOLDOWN_MS) {
        return { allowed: false, remainingMs: COOLDOWN_MS - timeSince };
      }
    }
    return { allowed: true };
  },
  set(userId, id) {
    const now = Date.now();
    this.limits.set(`pq_${id}`, now);
    this.limits.set(`user_${userId}_pq_${id}`, now);
  }
};

/**
 * Generate sequential quotation number: RMQ-YYYYMMDD-XXXX
 */
const generateQuotationNo = async () => {
  const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = `RMQ-${dateStr}-`;
  
  const lastQuote = await prisma.rMQuotation.findFirst({
    where: { quotationNo: { startsWith: prefix } },
    orderBy: { quotationNo: 'desc' }
  });

  let nextSeq = 1;
  if (lastQuote) {
    const parts = lastQuote.quotationNo.split('-');
    const lastNum = parseInt(parts[parts.length - 1], 10);
    if (!isNaN(lastNum)) {
      nextSeq = lastNum + 1;
    }
  }

  return `${prefix}${String(nextSeq).padStart(4, '0')}`;
};

/**
 * Sync expired status for active quotations whose expiryAt is past NOW
 */
const syncExpiredQuotations = async () => {
  try {
    const now = new Date();
    const expiredList = await prisma.rMQuotation.findMany({
      where: {
        expiryAt: { lt: now },
        status: { in: ['SENT', 'PARTIALLY_RESPONDED', 'DRAFT'] }
      }
    });

    for (const q of expiredList) {
      await prisma.rMQuotation.update({
        where: { id: q.id },
        data: { status: 'EXPIRED' }
      });
      // Mark pending suppliers as EXPIRED
      await prisma.rMQuotationSupplier.updateMany({
        where: { quotationId: q.id, status: 'PENDING' },
        data: { status: 'EXPIRED' }
      });
    }
  } catch (err) {
    console.error('[Sync Expired Quotations Error]', err);
  }
};

/**
 * GET /api/rm-quotations
 * List all internal RM quotations with filtering & supplier response breakdown
 */
const getAllQuotations = async (req, res, next) => {
  try {
    await syncExpiredQuotations();

    const { status, supplierId, search, startDate, endDate } = req.query;
    const where = {};

    if (status && status !== 'ALL') {
      where.status = status;
    }

    if (startDate || endDate) {
      where.quotationDate = {};
      if (startDate) where.quotationDate.gte = new Date(startDate);
      if (endDate) where.quotationDate.lte = new Date(endDate);
    }

    if (supplierId) {
      where.suppliers = {
        some: { supplierId }
      };
    }

    const quotations = await prisma.rMQuotation.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        creator: {
          select: { id: true, name: true, email: true }
        },
        items: true,
        suppliers: {
          include: {
            supplier: true,
            responses: {
              orderBy: { submittedAt: 'desc' },
              include: {
                items: {
                  include: {
                    quotationItem: true
                  }
                }
              }
            }
          }
        }
      }
    });

    const enrichedQuotations = await enrichQuotationsWithEmailLogs(quotations);

    // Format & calculate summary stats per quotation using each supplier's latest response
    const formatted = enrichedQuotations.map(q => {
      const totalSent = q.suppliers.length;
      const responsesIn = q.suppliers.filter(s => s.status === 'RESPONDED' && s.responses.length > 0).length;

      // Extract each supplier's LATEST response grand total to compute lowest total
      const responseTotals = q.suppliers
        .map(s => (s.responses && s.responses.length > 0) ? Number(s.responses[0].grandTotal) : null)
        .filter(t => t !== null && !isNaN(t) && t > 0);

      const lowestTotal = responseTotals.length > 0 ? Math.min(...responseTotals) : null;

      return {
        ...q,
        totalSent,
        responsesIn,
        lowestTotal
      };
    });

    const resultData = search && String(search).trim()
      ? filterAndRankFuzzy(formatted, search, (q) => [
          q.quotationNo,
          q.note,
          ...(Array.isArray(q.items) ? q.items.map((it) => it.materialName) : []),
          ...(Array.isArray(q.suppliers) ? q.suppliers.map((s) => s.supplier?.name) : [])
        ])
      : formatted;

    res.json({ success: true, data: resultData });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/rm-quotations/:id
 * Get single quotation detail with latest responses
 */
const getQuotationById = async (req, res, next) => {
  try {
    await syncExpiredQuotations();

    const { id } = req.params;
    const quotation = await prisma.rMQuotation.findUnique({
      where: { id },
      include: {
        creator: { select: { id: true, name: true, email: true } },
        items: true,
        suppliers: {
          include: {
            supplier: true,
            responses: {
              orderBy: { submittedAt: 'desc' },
              include: {
                items: {
                  include: { quotationItem: true }
                }
              }
            }
          }
        }
      }
    });

    if (!quotation) {
      return res.status(404).json({ success: false, message: 'RM Quotation not found' });
    }

    const [enriched] = await enrichQuotationsWithEmailLogs([quotation]);

    res.json({ success: true, data: enriched });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/rm-quotations
 * Create new RM Quotation Request & dispatch unique emails to selected suppliers
 */
const createQuotation = async (req, res, next) => {
  try {
    const { quotationDate, expiryAt, note, supplierIds, items } = req.body;

    if (!expiryAt) {
      return res.status(400).json({ success: false, message: 'Expiry date and time is required' });
    }

    if (!supplierIds || !Array.isArray(supplierIds) || supplierIds.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one supplier must be selected' });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'At least one raw material item is required' });
    }

    const quotationNo = await generateQuotationNo();
    const createdBy = req.user?.id;

    // Fetch suppliers to confirm emails
    const dbSuppliers = await prisma.supplier.findMany({
      where: { id: { in: supplierIds } }
    });

    if (dbSuppliers.length === 0) {
      return res.status(400).json({ success: false, message: 'No valid suppliers found' });
    }

    // Fetch materials and non-inventory items beforehand
    const materialIds = items.map(i => i.materialId).filter(Boolean);
    const [dbMaterials, dbNonInv] = await Promise.all([
      prisma.rawMaterial.findMany({
        where: { id: { in: materialIds } },
        include: { category: true }
      }),
      prisma.nonInventoryItem.findMany({
        where: { id: { in: materialIds } }
      })
    ]);

    const materialMap = new Map();
    dbMaterials.forEach(m => {
      materialMap.set(m.id, {
        name: m.name,
        code: m.code,
        itemType: 'RAW_MATERIAL',
        category: m.category?.name || 'General'
      });
    });
    dbNonInv.forEach(ni => {
      materialMap.set(ni.id, {
        name: ni.name,
        code: ni.code,
        itemType: 'NON_INVENTORY',
        category: ni.category || 'Non-Inventory'
      });
    });

    // 1. Create RMQuotation Header & Items in Transaction
    const newQuotation = await prisma.$transaction(async (tx) => {
      const qHeader = await tx.rMQuotation.create({
        data: {
          quotationNo,
          quotationDate: quotationDate ? new Date(quotationDate) : new Date(),
          expiryAt: new Date(expiryAt),
          note: note || null,
          status: 'SENT',
          createdBy
        }
      });

      // Create RMQuotationItems
      for (const item of items) {
        let materialName = item.materialName || 'Item';
        let materialCode = item.materialCode || null;
        let itemType = item.itemType || 'RAW_MATERIAL';
        let category = item.category || null;

        if (item.materialId) {
          const matched = materialMap.get(item.materialId);
          if (matched) {
            materialName = matched.name;
            materialCode = matched.code;
            itemType = matched.itemType;
            category = matched.category;
          }
        }

        await tx.rMQuotationItem.create({
          data: {
            quotationId: qHeader.id,
            materialId: item.materialId,
            materialName,
            materialCode,
            itemType,
            category,
            quantity: item.quantity || 1,
            unit: item.unit || 'Kg',
            gstApplicable: item.gstApplicable !== undefined ? Boolean(item.gstApplicable) : true,
            gstRate: item.gstRate || 18.00
          }
        });
      }

      // Create RMQuotationSupplier records with unique tokens
      for (const sup of dbSuppliers) {
        const secureToken = crypto.randomBytes(32).toString('hex');
        await tx.rMQuotationSupplier.create({
          data: {
            quotationId: qHeader.id,
            supplierId: sup.id,
            supplierEmail: sup.email || '',
            secureToken,
            status: 'PENDING'
          }
        });
      }

      return tx.rMQuotation.findUnique({
        where: { id: qHeader.id },
        include: {
          items: true,
          suppliers: { include: { supplier: true } }
        }
      });
    }, {
      maxWait: 8000,
      timeout: 25000
    });

    // 2. Dispatch emails to suppliers and capture delivery acknowledgements + message IDs
    const baseUrl = resolvePublicBaseUrl(req);

    const emailResults = await Promise.all(
      newQuotation.suppliers.map((supRow) => {
        const linkUrl = `${baseUrl}/quote/${newQuotation.id}/${supRow.secureToken}`;
        return sendRMQuotationRequestEmail({
          quotation: newQuotation,
          supplier: {
            ...supRow.supplier,
            id: supRow.supplierId,
            supplierEmail: sanitizeEmailValue(supRow.supplierEmail || supRow.supplier?.email),
          },
          secureToken: supRow.secureToken,
          linkUrl,
          triggerType: 'INITIAL_REQUEST',
        }).catch((err) => ({
          status: 'FAILED',
          logId: null,
          recipient: supRow.supplierEmail || supRow.supplier?.email || 'N/A',
          supplierName: supRow.supplier?.name || 'Supplier',
          messageId: null,
          smtpResponse: null,
          sentAt: new Date().toISOString(),
          errorMessage: err.message,
        }));
      })
    );

    const [enrichedNew] = await enrichQuotationsWithEmailLogs([newQuotation]);
    const sentOk = emailResults.filter((r) => r?.status === 'SENT').length;
    const totalReq = emailResults.length;

    res.status(201).json({
      success: true,
      message:
        sentOk === totalReq
          ? `Quotation request ${newQuotation.quotationNo} created and emailed to ${sentOk} supplier(s).`
          : `Quotation request ${newQuotation.quotationNo} created (${sentOk}/${totalReq} email(s) sent; check delivery logs).`,
      data: {
        ...(enrichedNew || newQuotation),
        emailResults,
      },
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/rm-quotations/public/:quotationId/:token
 * Public endpoint for supplier form view (un-authenticated)
 */
const getPublicQuotation = async (req, res, next) => {
  try {
    const { quotationId, token } = req.params;

    const supplierRelation = await prisma.rMQuotationSupplier.findFirst({
      where: {
        quotationId,
        secureToken: token
      },
      include: {
        supplier: true,
        quotation: {
          include: {
            items: true
          }
        },
        responses: {
          orderBy: { submittedAt: 'desc' },
          take: 1,
          include: {
            items: true
          }
        }
      }
    });

    if (!supplierRelation) {
      return res.status(404).json({ success: false, message: 'Invalid or unguessable quotation link' });
    }

    const now = new Date();
    const isExpired = new Date(supplierRelation.quotation.expiryAt) < now;

    res.json({
      success: true,
      data: {
        quotation: supplierRelation.quotation,
        supplier: supplierRelation.supplier,
        supplierRelationId: supplierRelation.id,
        supplierRelationStatus: supplierRelation.status,
        previousResponse: supplierRelation.responses[0] || null,
        isExpired
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/rm-quotations/public/:quotationId/:token/submit
 * Public endpoint for supplier price submission / resubmission (un-authenticated)
 */
const submitPublicQuotation = async (req, res, next) => {
  try {
    const { quotationId, token } = req.params;
    const { discount, shipping, otherCharges, supplierNote, items } = req.body;

    const supplierRelation = await prisma.rMQuotationSupplier.findFirst({
      where: {
        quotationId,
        secureToken: token
      },
      include: {
        supplier: true,
        quotation: {
          include: {
            items: true
          }
        }
      }
    });

    if (!supplierRelation) {
      return res.status(404).json({ success: false, message: 'Invalid or unguessable quotation link' });
    }

    const now = new Date();
    if (new Date(supplierRelation.quotation.expiryAt) < now) {
      return res.status(400).json({ success: false, message: 'This quotation request has expired. Submissions are closed.' });
    }

    if (!items || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Price inputs for requested line items are required' });
    }

    // Compute line subtotals, tax totals, and grand total
    let calculatedSubtotal = 0;
    let calculatedTaxTotal = 0;

    const processedItems = items.map(item => {
      const qItem = supplierRelation.quotation.items.find(qi => qi.id === item.quotationItemId);
      const qty = qItem ? Number(qItem.quantity) : 1;
      const unitPrice = Number(item.unitPrice) || 0;
      const lineSubtotal = qty * unitPrice;
      
      let lineTax = 0;
      const hasSubmittedGst = item.gstRate !== undefined && item.gstRate !== null && item.gstRate !== '' && !Number.isNaN(Number(item.gstRate));
      const gstRate = qItem && qItem.gstApplicable
        ? (hasSubmittedGst ? Number(item.gstRate) : Number(qItem.gstRate || 0))
        : 0;
      if (qItem && qItem.gstApplicable) {
        lineTax = (lineSubtotal * gstRate) / 100;
      }

      calculatedSubtotal += lineSubtotal;
      calculatedTaxTotal += lineTax;

      return {
        quotationItemId: item.quotationItemId,
        unitPrice,
        gstRate,
        lineSubtotal
      };
    });

    const discVal = Number(discount) || 0;
    const shipVal = Number(shipping) || 0;
    const otherVal = Number(otherCharges) || 0;

    const grandTotal = calculatedSubtotal + calculatedTaxTotal + shipVal + otherVal - discVal;

    // Create RMQuotationResponse header and items in transaction
    const savedResponse = await prisma.$transaction(async (tx) => {
      const responseHeader = await tx.rMQuotationResponse.create({
        data: {
          quotationSupplierId: supplierRelation.id,
          discount: discVal,
          shipping: shipVal,
          otherCharges: otherVal,
          supplierNote: supplierNote || null,
          subtotal: calculatedSubtotal,
          taxTotal: calculatedTaxTotal,
          grandTotal: Math.max(0, grandTotal),
          submittedAt: new Date()
        }
      });

      for (const pi of processedItems) {
        await tx.rMQuotationResponseItem.create({
          data: {
            responseId: responseHeader.id,
            quotationItemId: pi.quotationItemId,
            unitPrice: pi.unitPrice,
            gstRate: pi.gstRate,
            lineSubtotal: pi.lineSubtotal
          }
        });
      }

      // Update supplier status to RESPONDED
      await tx.rMQuotationSupplier.update({
        where: { id: supplierRelation.id },
        data: {
          status: 'RESPONDED',
          respondedAt: new Date()
        }
      });

      // Recalculate quotation overall status
      const allSuppliers = await tx.rMQuotationSupplier.findMany({
        where: { quotationId }
      });

      const totalSuppliersCount = allSuppliers.length;
      const respondedCount = allSuppliers.filter(s => s.status === 'RESPONDED').length;

      let newStatus = 'PARTIALLY_RESPONDED';
      if (respondedCount >= totalSuppliersCount) {
        newStatus = 'ALL_RESPONDED';
      }

      await tx.rMQuotation.update({
        where: { id: quotationId },
        data: { status: newStatus }
      });

      return tx.rMQuotationResponse.findUnique({
        where: { id: responseHeader.id },
        include: { items: true }
      });
    }, {
      maxWait: 15000,
      timeout: 30000
    });

    // Alert internal team & send supplier confirmation email
    sendRMQuotationResponseAlert({
      quotation: supplierRelation.quotation,
      supplierName: supplierRelation.supplier.name,
      supplierEmail: supplierRelation.supplierEmail || supplierRelation.supplier.email,
      grandTotal: savedResponse.grandTotal,
      expiryAt: supplierRelation.quotation.expiryAt,
      response: savedResponse,
      secureToken: token
    }).catch(err => console.error('[Response Alert Error]', err));

    // Create live notification and SSE broadcast for RM Quotation Received
    try {
      const notificationService = require('../notifications/notifications.service');
      const qRef = supplierRelation.quotation.quotationNo || supplierRelation.quotation.referenceNo || quotationId;
      await notificationService.createNotification({
        type: 'QUOTATION_RECEIVED',
        recipient_roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'],
        sender_role: 'SYSTEM',
        sender_id: 'system',
        reference_type: 'RM_QUOTATION',
        reference_id: quotationId,
        message: `Quotation received from ${supplierRelation.supplier.name} for RFQ #${qRef} (Grand Total: ₹${Number(savedResponse.grandTotal || 0).toLocaleString('en-IN')})`,
        metadata: {
          quotation_id: quotationId,
          quotation_ref: qRef,
          supplier_name: supplierRelation.supplier.name,
          grand_total: savedResponse.grandTotal,
          is_rm: true
        }
      });
    } catch (notifErr) {
      console.error('[RM Public Quotation] Error triggering QUOTATION_RECEIVED notification:', notifErr);
    }

    res.json({
      success: true,
      message: 'Quotation submitted successfully.',
      data: savedResponse
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/rm-quotations/public/:quotationId/:token/request-resubmission
 * Supplier requests buyer/admin for approval to resubmit/update pricing
 */
const requestResubmission = async (req, res, next) => {
  try {
    const { quotationId, token } = req.params;

    const supplierRelation = await prisma.rMQuotationSupplier.findFirst({
      where: { quotationId, secureToken: token },
      include: { supplier: true, quotation: true }
    });

    if (!supplierRelation) {
      return res.status(404).json({ success: false, message: 'Invalid quotation link' });
    }

    await prisma.rMQuotationSupplier.update({
      where: { id: supplierRelation.id },
      data: { status: 'RESUBMISSION_REQUESTED' }
    });

    try {
      const notificationService = require('../notifications/notifications.service');
      const qRef = supplierRelation.quotation.quotationNo || supplierRelation.quotation.referenceNo || quotationId;
      await notificationService.createNotification({
        type: 'QUOTATION_RESUBMISSION_REQUESTED',
        recipient_roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'],
        sender_role: 'SYSTEM',
        sender_id: 'system',
        reference_type: 'RM_QUOTATION',
        reference_id: quotationId,
        message: `Quotation resubmission requested by ${supplierRelation.supplier.name} for RFQ #${qRef}`,
        metadata: {
          quotation_id: quotationId,
          quotation_ref: qRef,
          supplier_name: supplierRelation.supplier.name,
          is_rm: true
        }
      });
    } catch (notifErr) {
      console.error('[RM Public Quotation] Error triggering resubmission notification:', notifErr);
    }

    res.json({
      success: true,
      message: 'Resubmission request sent to buyer/admin for approval.'
    });
  } catch (err) {
    next(err);
  }
};

/**
 * POST /api/rm-quotations/:id/resend-supplier-link
 * Internal Admin approves resubmission & emails access link to supplier
 */
const resendSupplierLink = async (req, res, next) => {
  try {
    const { id: quotationId } = req.params;
    const { supplierId } = req.body;

    const quotation = await prisma.rMQuotation.findUnique({
      where: { id: quotationId },
      include: { items: true }
    });

    if (!quotation) {
      return res.status(404).json({ success: false, message: 'Quotation not found' });
    }

    if (quotation.status === 'CONVERTED') {
      return res.status(400).json({ success: false, message: 'Cannot resend access link for a quotation that has already been converted into a Direct Order.' });
    }

    const supplierRelation = await prisma.rMQuotationSupplier.findFirst({
      where: { quotationId, supplierId },
      include: { supplier: true }
    });

    if (!supplierRelation) {
      return res.status(404).json({ success: false, message: 'Supplier relation not found' });
    }

    const wasResubmissionRequest = supplierRelation.status === 'RESUBMISSION_REQUESTED';

    // Check actual email dispatch history so previously FAILED / NOT_LOGGED emails can retry immediately
    const priorLogs = await prisma.communicationLog.findMany({
      where: {
        documentType: 'RM_QUOTATION',
        documentNo: quotation.quotationNo,
        channel: 'EMAIL',
      },
      orderBy: { createdAt: 'desc' },
    });
    const priorDelivery = summarizeSupplierEmailDelivery(supplierRelation, priorLogs);
    const hasRecentSuccessfulSend = Boolean(priorDelivery.sentAt);

    // Rate limit resend link to once per 6 hours after a verified SENT email (unless Resubmission Approved)
    const COOLDOWN_HOURS = 6;
    const COOLDOWN_MS = COOLDOWN_HOURS * 60 * 60 * 1000;

    const userId = req.user?.id || 'system';
    const checkResult = emailRateLimiter.check(userId, `${quotationId}_${supplierId}`, COOLDOWN_HOURS);

    if (hasRecentSuccessfulSend && !wasResubmissionRequest) {
      const timeSinceSent = priorDelivery.sentAt ? Date.now() - new Date(priorDelivery.sentAt).getTime() : Infinity;
      const memRemaining = checkResult.allowed ? 0 : checkResult.remainingMs;
      const dbRemaining = timeSinceSent < COOLDOWN_MS ? COOLDOWN_MS - timeSinceSent : 0;
      const remainingMs = Math.max(memRemaining, dbRemaining);

      if (remainingMs > 0) {
        const remainingMins = Math.ceil(remainingMs / (60 * 1000));
        const hours = Math.floor(remainingMins / 60);
        const mins = remainingMins % 60;
        const timeStr = hours > 0 ? `${hours}h ${mins}m` : `${mins}m`;

        return res.status(429).json({
          success: false,
          message: `Access link send limit reached. Please wait ${timeStr} before re-sending to this supplier.`
        });
      }
    }

    const baseUrl = resolvePublicBaseUrl(req);
    const linkUrl = `${baseUrl}/quote/${quotation.id}/${supplierRelation.secureToken}`;
    const liveEmail = sanitizeEmailValue(supplierRelation.supplier?.email);
    const snapshotEmail = sanitizeEmailValue(supplierRelation.supplierEmail);
    const targetEmail = (liveEmail && liveEmail !== 'abc123@gmail.com' ? liveEmail : snapshotEmail) || liveEmail;

    const emailResult = await sendRMQuotationRequestEmail({
      quotation,
      supplier: {
        ...supplierRelation.supplier,
        id: supplierRelation.supplierId,
        supplierEmail: targetEmail,
      },
      secureToken: supplierRelation.secureToken,
      linkUrl,
      triggerType: wasResubmissionRequest ? 'APPROVE_RESUBMISSION' : 'RESEND_LINK',
    });

    if (emailResult?.status !== 'SENT') {
      return res.status(emailResult?.status === 'SKIPPED' ? 400 : 502).json({
        success: false,
        message: emailResult?.errorMessage || `Email delivery to ${supplierRelation.supplier?.name} failed.`,
        data: emailResult,
      });
    }

    // Update status to PENDING (when resubmission approved) and update sentAt + synced email upon confirmed SMTP send
    await prisma.rMQuotationSupplier.update({
      where: { id: supplierRelation.id },
      data: {
        status: 'PENDING',
        supplierEmail: targetEmail || supplierRelation.supplierEmail,
        sentAt: new Date(emailResult.sentAt || Date.now()),
      }
    });
    emailRateLimiter.set(userId, `${quotationId}_${supplierId}`);

    res.json({
      success: true,
      message: wasResubmissionRequest
        ? `Resubmission approved and emailed to ${supplierRelation.supplier.name}.`
        : `Quotation access link emailed to ${supplierRelation.supplier.name}.`,
      data: emailResult,
    });
  } catch (err) {
    next(err);
  }
};

/**
 * GET /api/rm-quotations/:id/email-preview
 * Renders exact HTML/text email previews alongside live delivery acknowledgement logs per supplier
 */
const getQuotationEmailPreview = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { supplierId } = req.query;

    const quotation = await prisma.rMQuotation.findUnique({
      where: { id },
      include: {
        items: true,
        suppliers: {
          include: { supplier: true },
        },
      },
    });

    if (!quotation) {
      return res.status(404).json({ success: false, message: 'RM Quotation not found' });
    }

    let settings = {};
    try {
      settings = await getTaxSettingsData();
    } catch (_) {
      settings = {};
    }

    const logs = await prisma.communicationLog.findMany({
      where: {
        documentType: 'RM_QUOTATION',
        documentNo: quotation.quotationNo,
        channel: 'EMAIL',
      },
      orderBy: { createdAt: 'desc' },
    });

    const baseUrl = resolvePublicBaseUrl(req);
    const targetSuppliers = supplierId
      ? quotation.suppliers.filter((s) => s.supplierId === supplierId)
      : quotation.suppliers;

    const listToRender = targetSuppliers.length > 0 ? targetSuppliers : quotation.suppliers;

    const previews = listToRender.map((supRow) => {
      const emailDelivery = summarizeSupplierEmailDelivery(supRow, logs);
      const supplierEmail = sanitizeEmailValue(supRow.supplierEmail || supRow.supplier?.email || '');
      const fallbackUrl = `${baseUrl}/quote/${quotation.id}/${supRow.secureToken}`;
      const latestLoggedUrl = emailDelivery.attempts?.[0]?.linkUrl;
      const linkUrl = latestLoggedUrl || fallbackUrl;

      const content = buildRMQuotationEmailContent({
        quotation,
        supplier: {
          ...supRow.supplier,
          id: supRow.supplierId,
          supplierEmail,
        },
        settings,
        linkUrl,
      });

      return {
        supplierId: supRow.supplierId,
        supplierName: supRow.supplier?.name || 'Supplier',
        supplierEmail: supplierEmail || 'No Email Registered',
        supplierStatus: supRow.status,
        linkUrl,
        emailDelivery,
        subject: content.subject,
        textBody: content.textBody,
        htmlBody: content.htmlBody,
      };
    });

    res.json({
      success: true,
      data: {
        quotationId: quotation.id,
        quotationNo: quotation.quotationNo,
        quotationDate: quotation.quotationDate,
        expiryAt: quotation.expiryAt,
        status: quotation.status,
        companyName: settings?.companyName || 'Leonex',
        previews,
      },
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getAllQuotations,
  getQuotationById,
  createQuotation,
  getPublicQuotation,
  submitPublicQuotation,
  requestResubmission,
  resendSupplierLink,
  getQuotationEmailPreview
};
