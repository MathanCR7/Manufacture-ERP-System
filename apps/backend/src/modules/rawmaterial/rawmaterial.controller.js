const { z } = require('zod');
const prisma = require('../../database/prisma');
const { generateRmId } = require('../../utils/rmIdGenerator');
const { generateReferenceNo } = require('../../utils/referenceGenerator');
const { getConversionFactor } = require('../../utils/uomConversion');
const {
  resolveProductRmBaseQty,
  normalizeQtyToBaseUom,
  resolveUsageQtyToBase
} = require('../../utils/rmUomNormalize');
const { filterAndRankFuzzy } = require('../../utils/smartFuzzyMatch');
const workflowNotifications = require('../notifications/workflow.notifications');
const { receivePOAndProcess, cleanupPOReceiptsAndBatches, autoHealMultiItemGrnBatches } = require('../grn/grn.helper');
const { savePaymentImageToDisk, saveSupplierInvoiceToDisk, renameInvoiceFileOnDisk, deletePaymentImageFromDisk } = require('../../utils/paymentFileStorage');

const isUuid = (value) => {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
};

const resolveUomId = async (value) => {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (isUuid(trimmed)) {
    const existing = await prisma.uOM.findUnique({ where: { id: trimmed } });
    if (existing) return existing.id;
  }

  const normalized = trimmed.toLowerCase();
  const existingUom = await prisma.uOM.findFirst({
    where: {
      isActive: true,
      OR: [
        { abbreviation: { equals: normalized, mode: 'insensitive' } },
        { name: { equals: normalized, mode: 'insensitive' } }
      ]
    }
  });

  if (existingUom) return existingUom.id;

  const newUom = await prisma.uOM.create({
    data: {
      name: trimmed,
      abbreviation: trimmed,
      isActive: true
    }
  });

  return newUom.id;
};

const formatZodError = (err) => {
  const issues = err?.issues || err?.errors || [];
  if (Array.isArray(issues) && issues.length > 0) {
    return issues.map(i => `${i.path?.join('.') || 'field'}: ${i.message}`).join(', ');
  }
  return err?.message || 'Validation error';
};

const parseDateSafe = (val) => {
  if (!val) return null;
  if (val instanceof Date) return isNaN(val.getTime()) ? null : val;
  if (typeof val !== 'string') return null;
  val = val.trim();
  if (!val) return null;
  // Match DD-MM-YYYY or DD/MM/YYYY or DD.MM.YYYY
  const dmyMatch = val.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmyMatch) {
    const day = parseInt(dmyMatch[1], 10);
    const month = parseInt(dmyMatch[2], 10);
    const year = parseInt(dmyMatch[3], 10);
    const d = new Date(year, month - 1, day);
    return isNaN(d.getTime()) ? null : d;
  }
  const parsed = new Date(val);
  return isNaN(parsed.getTime()) ? null : parsed;
};

const validatePOBatches = (items) => {
  if (!Array.isArray(items)) return null;
  for (let itIdx = 0; itIdx < items.length; itIdx++) {
    const item = items[itIdx];
    const itemTitle = item.name || `Item #${itIdx + 1}`;
    if (Array.isArray(item.batches) && item.batches.length > 0) {
      for (let bIdx = 0; bIdx < item.batches.length; bIdx++) {
        const b = item.batches[bIdx];
        const batchLabel = `Item "${itemTitle}" Batch #${bIdx + 1}${b.batchNumber ? ` (${b.batchNumber})` : ''}`;

        if (!b.batchNumber || !String(b.batchNumber).trim()) {
          return `${batchLabel}: Our Batch is mandatory.`;
        }

        const bQty = parseFloat(b.quantity ?? b.batchQuantity) || 0;
        if (bQty <= 0) {
          return `${batchLabel}: Batch Quantity is mandatory and must be greater than 0.`;
        }

        if (!b.weight || !String(b.weight).trim()) {
          return `${batchLabel}: Weight is mandatory.`;
        }

        if (!b.mfgBatchNo || !String(b.mfgBatchNo).trim()) {
          return `${batchLabel}: MFG Batch is mandatory.`;
        }

        if (!b.mfgDate || !String(b.mfgDate).trim()) {
          return `${batchLabel}: MFG Date is mandatory.`;
        }

        const mfgParsed = parseDateSafe(b.mfgDate);
        if (!mfgParsed) {
          return `${batchLabel}: Invalid MFG Date format.`;
        }

        if (!b.expDate || !String(b.expDate).trim()) {
          return `${batchLabel}: Exp Date is mandatory.`;
        }

        const expParsed = parseDateSafe(b.expDate);
        if (!expParsed) {
          return `${batchLabel}: Invalid Exp Date format.`;
        }

        if (expParsed < mfgParsed) {
          return `${batchLabel}: Exp Date cannot be earlier than MFG Date.`;
        }
      }
    }
  }
  return null;
};

exports.generateRmId = async (req, res, next) => {
  try {
    const candidateId = await generateRmId(prisma);
    res.json({ candidateId });
  } catch (error) {
    next(error);
  }
};

exports.rotateRmId = async (req, res, next) => {
  try {
    const candidateId = await generateRmId(prisma);
    res.json({ candidateId });
  } catch (error) {
    next(error);
  }
};

exports.getNextPoReferenceNo = async (req, res, next) => {
  try {
    const candidateId = await generateReferenceNo(prisma, 'RawMaterialPO', 'PO');
    res.json({ candidateId, nextReferenceNo: candidateId, referenceNo: candidateId });
  } catch (error) {
    next(error);
  }
};

exports.getPOs = async (req, res, next) => {
  try {
    const pos = await prisma.rawMaterialPO.findMany({
      where: {
        status: { not: 'DELETED' }
      },
      orderBy: { createdAt: 'desc' },
      include: {
        uom: true,
        supplier: true,
        user: { select: { name: true, email: true } },
        inventoryBatches: {
          include: { uom: true },
          orderBy: { createdAt: 'desc' }
        },
        grnReceives: {
          include: {
            items: true,
            inventoryBatches: true,
            labTest: true
          },
          orderBy: { createdAt: 'desc' }
        }
      }
    });

    const formattedPos = pos.map(po => ({
      id: po.id,
      referenceNo: po.referenceNo || 'N/A',
      rmId: po.rmId,
      name: po.name,
      quantity: po.quantity,
      amount: po.amount,
      uom: po.uom ? (po.uom.abbreviation || po.uom.name) : null,
      supplierName: po.supplier ? po.supplier.name : null,
      supplier: po.supplier ? {
        id: po.supplier.id,
        name: po.supplier.name,
        contactPerson: po.supplier.contactPerson,
        phone: po.supplier.phone,
        email: po.supplier.email,
        gstin: po.supplier.gstin,
        pan: po.supplier.pan,
        address: po.supplier.address,
        openingBalance: po.supplier.openingBalance,
        status: po.supplier.status
      } : null,
      supplierId: po.supplierId,
      expectedDelivery: po.expectedDelivery,
      status: po.status,
      createdAt: po.createdAt,
      updatedAt: po.updatedAt || po.createdAt,
      subtotal: po.subtotal,
      orderTax: po.orderTax,
      discount: po.discount,
      shipping: po.shipping,
      otherCharges: po.otherCharges,
      cgst: po.cgst,
      sgst: po.sgst,
      igst: po.igst,
      grandTotal: po.grandTotal,
      items: po.items,
      notes: po.notes,
      creator: po.user?.name || 'Admin Master',
      createdBy: po.user,
      batchQuantity: po.batchQuantity ? parseFloat(po.batchQuantity) : null,
      weight: po.weight,
      mfgBatchNo: po.mfgBatchNo,
      mfgDate: po.mfgDate,
      expDate: po.expDate,
      paymentStatus: po.paymentStatus || 'UNPAID',
      paidAmount: parseFloat(po.paidAmount || 0),
      paymentMode: po.paymentMode || null,
      paymentRef: po.paymentRef || null,
      paymentImage: po.paymentImage || null,
      paymentNotes: po.paymentNotes || null,
      paymentDate: po.paymentDate || null,
      paymentHistory: (Array.isArray(po.paymentHistory) && po.paymentHistory.length > 0)
        ? po.paymentHistory
        : (parseFloat(po.paidAmount || 0) > 0 ? [{
            id: `legacy-${po.id}`,
            amount: parseFloat(po.paidAmount),
            paymentDate: po.paymentDate || po.createdAt,
            paymentMode: po.paymentMode || 'BANK_TRANSFER',
            paymentRef: po.paymentRef || '',
            paymentImage: po.paymentImage || null,
            paymentNotes: po.paymentNotes || '',
            createdAt: po.paymentDate || po.createdAt
          }] : []),
      supplierInvoiceNo: po.supplierInvoiceNo,
      supplierInvoiceDate: po.supplierInvoiceDate,
      supplierInvoiceFile: po.supplierInvoiceFile || null,
      transportMode: po.transportMode || 'ROAD',
      transporterName: po.transporterName,
      vehicleNumber: po.vehicleNumber,
      ewayBillNo: po.ewayBillNo,
      ewayBillDate: po.ewayBillDate,
      tillDate: po.tillDate,
      inventoryBatches: po.inventoryBatches || [],
      grnReceives: po.grnReceives || []
    }));

    res.json(formattedPos);
  } catch (error) {
    next(error);
  }
};

const installmentItemSchema = z.object({
  id: z.string().optional(),
  amount: z.coerce.number().positive(),
  paymentDate: z.string().nullable().optional(),
  paymentMode: z.string().trim().nullable().optional(),
  paymentRef: z.string().trim().nullable().optional(),
  paymentImage: z.string().trim().nullable().optional(),
  paymentNotes: z.string().trim().nullable().optional(),
  createdAt: z.string().nullable().optional(),
});

const updatePOPaymentSchema = z.object({
  paymentStatus: z.string().trim().optional(),
  paidAmount: z.coerce.number().nonnegative().optional(),
  paymentMode: z.string().trim().nullable().optional(),
  paymentRef: z.string().trim().nullable().optional(),
  paymentImage: z.string().trim().nullable().optional(),
  paymentNotes: z.string().trim().nullable().optional(),
  paymentDate: z.string().nullable().optional(),
  paymentHistory: z.array(z.any()).optional(),
  newInstallment: installmentItemSchema.optional(),
  installmentAction: z.string().optional(),
  installmentId: z.string().optional(),
});

exports.updatePOPayment = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { 
      paymentStatus, paidAmount, paymentMode, paymentRef, 
      paymentImage, paymentNotes, paymentDate, paymentHistory,
      newInstallment, installmentAction, installmentId 
    } = updatePOPaymentSchema.parse(req.body);

    const po = await prisma.rawMaterialPO.findUnique({ 
      where: { id },
      include: {
        uom: true,
        supplier: true
      }
    });
    if (!po) {
      return res.status(404).json({ error: 'Purchase Order not found' });
    }

    const totalAmount = Number(po.grandTotal && Number(po.grandTotal) > 0 ? po.grandTotal : po.amount || 0);

    // Existing installments array
    let currentHistory = [];
    if (Array.isArray(po.paymentHistory) && po.paymentHistory.length > 0) {
      currentHistory = [...po.paymentHistory];
    } else if (Number(po.paidAmount) > 0) {
      currentHistory = [{
        id: `legacy-${po.id}`,
        amount: Number(po.paidAmount),
        paymentDate: po.paymentDate ? new Date(po.paymentDate).toISOString() : (po.updatedAt || po.createdAt).toISOString(),
        paymentMode: po.paymentMode || 'BANK_TRANSFER',
        paymentRef: po.paymentRef || null,
        paymentImage: po.paymentImage || null,
        paymentNotes: po.paymentNotes || 'Initial payment',
        createdAt: (po.paymentDate || po.createdAt).toISOString()
      }];
    }

    let finalHistory = currentHistory;

    // Handle different update modes
    if (installmentAction === 'UNPAID' || paymentStatus === 'UNPAID') {
      finalHistory = [];
    } else if (paymentHistory !== undefined && Array.isArray(paymentHistory)) {
      if (paymentHistory.length > 0) {
        // Full installment history array provided from client
        finalHistory = paymentHistory.map((item, idx) => {
          const itemAmount = Number(item.amount || 0);
          const itemKey = item.id || `inst_${Date.now()}_${idx}`;
          let itemImg = item.paymentImage || null;
          if (itemImg && itemImg.startsWith('data:')) {
            itemImg = savePaymentImageToDisk(itemImg, po.referenceNo || po.id, null, itemKey);
          }
          return {
            id: itemKey,
            amount: Math.round(itemAmount * 100) / 100,
            paymentDate: item.paymentDate ? new Date(item.paymentDate).toISOString() : new Date().toISOString(),
            paymentMode: item.paymentMode || 'BANK_TRANSFER',
            paymentRef: item.paymentRef || null,
            paymentImage: itemImg,
            paymentNotes: item.paymentNotes || null,
            createdAt: item.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
        });
      } else if (Number(paidAmount) > 0 || paymentStatus === 'PAID') {
        // Fallback: If empty array was sent but paidAmount > 0 or status is PAID, synthesize installment!
        const settleAmt = Number(paidAmount) > 0 ? Number(paidAmount) : totalAmount;
        let imgPath = po.paymentImage;
        if (paymentImage && paymentImage.startsWith('data:')) {
          imgPath = savePaymentImageToDisk(paymentImage, po.referenceNo || po.id, po.paymentImage, `inst_${Date.now()}`);
        } else if (paymentImage !== undefined) {
          imgPath = paymentImage;
        }
        finalHistory = [{
          id: `inst_${Date.now()}`,
          amount: Math.round(settleAmt * 100) / 100,
          paymentDate: paymentDate ? new Date(paymentDate).toISOString() : new Date().toISOString(),
          paymentMode: paymentMode || po.paymentMode || 'BANK_TRANSFER',
          paymentRef: paymentRef || po.paymentRef || null,
          paymentImage: imgPath,
          paymentNotes: paymentNotes || po.paymentNotes || 'Payment settlement',
          createdAt: new Date().toISOString()
        }];
      } else {
        finalHistory = [];
      }
    } else if (newInstallment) {
      const itemKey = newInstallment.id || `inst_${Date.now()}`;
      let itemImg = newInstallment.paymentImage || null;
      if (itemImg && itemImg.startsWith('data:')) {
        itemImg = savePaymentImageToDisk(itemImg, po.referenceNo || po.id, null, itemKey);
      }
      const newEntry = {
        id: itemKey,
        amount: Math.round(Number(newInstallment.amount) * 100) / 100,
        paymentDate: newInstallment.paymentDate ? new Date(newInstallment.paymentDate).toISOString() : new Date().toISOString(),
        paymentMode: newInstallment.paymentMode || 'BANK_TRANSFER',
        paymentRef: newInstallment.paymentRef || null,
        paymentImage: itemImg,
        paymentNotes: newInstallment.paymentNotes || null,
        createdAt: new Date().toISOString(),
      };
      finalHistory = [...currentHistory, newEntry];
    } else if (installmentAction === 'DELETE' && installmentId) {
      const toDelete = currentHistory.find(item => item.id === installmentId);
      if (toDelete && toDelete.paymentImage) {
        deletePaymentImageFromDisk(toDelete.paymentImage);
      }
      finalHistory = currentHistory.filter(item => item.id !== installmentId);
    } else if (paidAmount !== undefined && Number(paidAmount) > 0) {
      let imgPath = po.paymentImage;
      if (paymentImage !== undefined) {
        if (paymentImage && paymentImage.startsWith('data:')) {
          imgPath = savePaymentImageToDisk(paymentImage, po.referenceNo || po.id, po.paymentImage, `inst_${Date.now()}`);
        } else {
          imgPath = paymentImage;
        }
      }
      finalHistory = [{
        id: `inst_${Date.now()}`,
        amount: Math.round(Number(paidAmount) * 100) / 100,
        paymentDate: paymentDate ? new Date(paymentDate).toISOString() : new Date().toISOString(),
        paymentMode: paymentMode || po.paymentMode || 'BANK_TRANSFER',
        paymentRef: paymentRef || po.paymentRef || null,
        paymentImage: imgPath,
        paymentNotes: paymentNotes || po.paymentNotes || 'Payment settlement',
        createdAt: new Date().toISOString()
      }];
    } else if (paymentStatus === 'PAID') {
      const settleAmount = totalAmount > 0 ? totalAmount : Number(po.amount || 0);
      finalHistory = [{
        id: `inst_${Date.now()}`,
        amount: Math.round(settleAmount * 100) / 100,
        paymentDate: new Date().toISOString(),
        paymentMode: paymentMode || po.paymentMode || 'BANK_TRANSFER',
        paymentRef: paymentRef || po.paymentRef || null,
        paymentImage: po.paymentImage || null,
        paymentNotes: paymentNotes || 'Full payment settlement',
        createdAt: new Date().toISOString()
      }];
    }

    // Recalculate total amount paid
    const totalPaidCalculated = finalHistory.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
    const roundedPaid = Math.round(totalPaidCalculated * 100) / 100;

    let resolvedStatus = paymentStatus;
    if (resolvedStatus) {
      const upper = resolvedStatus.toUpperCase();
      if (upper === 'PENDING' || upper === 'DRAFT' || upper === 'DUE') resolvedStatus = 'UNPAID';
      else if (upper === 'PARTIAL') resolvedStatus = 'PARTIALLY_PAID';
      else if (upper === 'PAID') resolvedStatus = 'PAID';
      else if (upper === 'UNPAID') resolvedStatus = 'UNPAID';
      else resolvedStatus = upper;
    }

    if (roundedPaid === 0) {
      resolvedStatus = 'UNPAID';
    } else if (roundedPaid >= totalAmount && totalAmount > 0) {
      resolvedStatus = 'PAID';
    } else if (roundedPaid > 0 && roundedPaid < totalAmount) {
      resolvedStatus = 'PARTIALLY_PAID';
    } else if (!resolvedStatus) {
      resolvedStatus = 'UNPAID';
    }

    // Pick latest installment for top-level columns
    const latestInstallment = finalHistory.length > 0 
      ? [...finalHistory].sort((a, b) => new Date(b.paymentDate) - new Date(a.paymentDate))[0] 
      : null;

    const updateData = {
      paymentStatus: resolvedStatus,
      paidAmount: roundedPaid,
      paymentHistory: finalHistory,
      paymentDate: latestInstallment ? new Date(latestInstallment.paymentDate) : null,
      paymentMode: latestInstallment ? latestInstallment.paymentMode : null,
      paymentRef: latestInstallment ? latestInstallment.paymentRef : null,
      paymentImage: latestInstallment ? latestInstallment.paymentImage : null,
      paymentNotes: latestInstallment ? latestInstallment.paymentNotes : null,
    };

    const updated = await prisma.rawMaterialPO.update({
      where: { id },
      data: updateData,
      include: {
        uom: true,
        supplier: true
      }
    });

    const formattedUpdated = {
      ...updated,
      supplierName: updated.supplier?.name || updated.supplier?.contactPerson || '—',
      paidAmount: parseFloat(updated.paidAmount || 0),
      paymentHistory: Array.isArray(updated.paymentHistory) ? updated.paymentHistory : finalHistory
    };

    res.json(formattedUpdated);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: formatZodError(error), details: error.issues || error.errors });
    }
    next(error);
  }
};

exports.getPOById = async (req, res, next) => {
  try {
    const { id } = req.params;
    const po = await prisma.rawMaterialPO.findFirst({
      where: {
        OR: [
          { id },
          { referenceNo: id }
        ]
      },
      include: {
        uom: true,
        user: { select: { name: true, email: true } },
        idRegistry: true,
        supplier: true,
        inventoryBatches: {
          include: {
            uom: true,
          },
          orderBy: { createdAt: 'desc' },
        },
        grnReceives: {
          include: {
            items: true,
            inventoryBatches: true,
            receiver: { select: { name: true, email: true } },
            labTest: {
              include: {
                testResults: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        },
      }
    });

    if (!po) {
      return res.status(404).json({ error: 'Purchase Order not found' });
    }

    // Auto-heal if PO is in ORDERED or PENDING status but still has residual GRNs or Batches
    if ((po.status === 'ORDERED' || po.status === 'PENDING' || po.status === 'DRAFT') && 
        (po.grnReceives?.length > 0 || po.inventoryBatches?.length > 0 || po.deliveredStatus === 'FULLY_DELIVERED' || Number(po.totalReceivedQty || 0) > 0)) {
      try {
        await cleanupPOReceiptsAndBatches({ poId: po.id, tx: prisma });
        po.grnReceives = [];
        po.inventoryBatches = [];
        po.deliveredStatus = 'PENDING';
        po.totalReceivedQty = 0;
      } catch (err) {
        console.error(`[GET PO BY ID] Cleanup error for ${po.referenceNo}:`, err);
      }
    }

    // Auto-heal multi-item GRN batches if any GRN has been received
    if (Array.isArray(po.grnReceives) && po.grnReceives.length > 0) {
      let anyHealed = false;
      for (const g of po.grnReceives) {
        const healed = await autoHealMultiItemGrnBatches(g, prisma, po);
        if (healed) anyHealed = true;
      }
      if (anyHealed) {
        po.inventoryBatches = await prisma.inventoryBatch.findMany({
          where: { poId: po.id },
          include: { uom: true },
          orderBy: { createdAt: 'desc' }
        });
      }
    }

    const formattedPo = {
      ...po,
      paymentHistory: (Array.isArray(po.paymentHistory) && po.paymentHistory.length > 0)
        ? po.paymentHistory
        : (parseFloat(po.paidAmount || 0) > 0 ? [{
            id: `legacy-${po.id}`,
            amount: parseFloat(po.paidAmount),
            paymentDate: po.paymentDate || po.createdAt,
            paymentMode: po.paymentMode || 'BANK_TRANSFER',
            paymentRef: po.paymentRef || '',
            paymentImage: po.paymentImage || null,
            paymentNotes: po.paymentNotes || '',
            createdAt: po.paymentDate || po.createdAt
          }] : [])
    };

    res.json(formattedPo);
  } catch (error) {
    next(error);
  }
};

const createPOSchema = z.object({
  rmId: z.string().trim().min(1).max(20, "RM ID cannot exceed 20 characters"), 
  name: z.string().min(2),
  quantity: z.coerce.number().positive(),
  amount: z.coerce.number().nonnegative(),
  uomId: z.string().min(1),
  expectedDelivery: z.string().min(1),
  supplierId: z.string().uuid().nullable().optional().or(z.literal('')),
  
  status: z.enum(['PENDING', 'ORDERED', 'RECEIVED', 'DRAFT']).optional().default('PENDING'),
  
  // Financial details
  subtotal: z.coerce.number().optional(),
  orderTax: z.coerce.number().optional(),
  discount: z.coerce.number().optional(),
  shipping: z.coerce.number().optional(),
  otherCharges: z.coerce.number().optional(),
  cgst: z.coerce.number().optional(),
  sgst: z.coerce.number().optional(),
  igst: z.coerce.number().optional(),
  grandTotal: z.coerce.number().optional(),
  items: z.any().optional(),
  notes: z.string().nullable().optional(),
  expiryDate: z.string().nullable().optional(),
  weight: z.string().nullable().optional(),
  mfgBatchNo: z.string().nullable().optional(),
  batchQuantity: z.coerce.number().nullable().optional(),
  mfgDate: z.string().nullable().optional(),
  expDate: z.string().nullable().optional(),
  quotationId: z.string().nullable().optional(),

  // Supplier Invoice & Logistics / E-Way Bill Details
  supplierInvoiceNo: z.string().trim().nullable().optional(),
  supplierInvoiceDate: z.string().nullable().optional(),
  supplierInvoiceFile: z.string().trim().nullable().optional(),
  transportMode: z.string().trim().nullable().optional(),
  transporterName: z.string().trim().nullable().optional(),
  vehicleNumber: z.string().trim().nullable().optional(),
  ewayBillNo: z.string().trim().nullable().optional(),
  ewayBillDate: z.string().nullable().optional(),
  tillDate: z.string().nullable().optional(),

  // Payment Details
  paymentStatus: z.string().trim().nullable().optional(),
  paidAmount: z.coerce.number().nonnegative().optional(),
  paymentMode: z.string().trim().nullable().optional(),
  paymentRef: z.string().trim().nullable().optional(),
  paymentImage: z.string().trim().nullable().optional(),
  paymentNotes: z.string().trim().nullable().optional(),
  paymentDate: z.string().nullable().optional(),
});

exports.createPO = async (req, res, next) => {
  try {
    const parsedData = createPOSchema.parse(req.body);
    const batchError = validatePOBatches(parsedData.items);
    if (batchError) {
      return res.status(400).json({ error: batchError });
    }
    const resolvedUomId = await resolveUomId(parsedData.uomId);
    
    if (!resolvedUomId) {
      return res.status(400).json({ error: 'Invalid UOM provided' });
    }
    
    let targetStatus = (parsedData.status || 'PENDING').toUpperCase();
    if (targetStatus === 'DRAFT') targetStatus = 'PENDING';

    if (targetStatus === 'RECEIVED') {
      const deliveryDate = new Date(parsedData.expectedDelivery);
      const now = new Date();
      const endOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      if (deliveryDate > endOfToday) {
        return res.status(400).json({
          error: 'When Purchase Status is Received, the date can only be today or a previous day (cannot be tomorrow or future dates).'
        });
      }
    }

    const referenceNo = await generateReferenceNo(prisma, 'RawMaterialPO', 'PO');

    const createdPO = await prisma.$transaction(async (tx) => {
      await tx.idRegistry.upsert({
        where: { id: parsedData.rmId },
        update: { status: 'ACTIVE' },
        create: {
          id: parsedData.rmId,
          status: 'ACTIVE',
          createdBy: req.user.id
        }
      });

      const initialPoStatus = targetStatus === 'RECEIVED' ? 'RECEIVED' : targetStatus;
      const resolvedExpiryDate = parsedData.expiryDate 
        ? parseDateSafe(parsedData.expiryDate) 
        : (Array.isArray(parsedData.items) && parsedData.items[0]?.expDate ? parseDateSafe(parsedData.items[0].expDate) : null);

      const resolvedBatchQuantity = parsedData.batchQuantity !== undefined && parsedData.batchQuantity !== null
        ? parsedData.batchQuantity
        : (Array.isArray(parsedData.items) && parsedData.items[0]?.batches?.[0]?.batchQuantity !== undefined
            ? parseFloat(parsedData.items[0].batches[0].batchQuantity)
            : (Array.isArray(parsedData.items) && parsedData.items[0]?.batches?.[0]?.quantity !== undefined
                ? parseFloat(parsedData.items[0].batches[0].quantity)
                : (Array.isArray(parsedData.items) && parsedData.items[0]?.batchQuantity !== undefined
                    ? parseFloat(parsedData.items[0].batchQuantity)
                    : null)));

      let resolvedPaymentStatus = parsedData.paymentStatus || 'UNPAID';
      const upperPay = resolvedPaymentStatus.toUpperCase();
      if (upperPay === 'PENDING' || upperPay === 'DRAFT' || upperPay === 'DUE') resolvedPaymentStatus = 'UNPAID';
      else if (upperPay === 'PARTIAL') resolvedPaymentStatus = 'PARTIALLY_PAID';
      else if (upperPay === 'PAID') resolvedPaymentStatus = 'PAID';
      else if (upperPay === 'UNPAID') resolvedPaymentStatus = 'UNPAID';
      else resolvedPaymentStatus = upperPay;

      const grandTotalVal = Number(parsedData.grandTotal || parsedData.amount || 0);
      let resolvedPaidAmount = parsedData.paidAmount !== undefined ? Number(parsedData.paidAmount) : 0;
      if (resolvedPaymentStatus === 'PAID' && resolvedPaidAmount === 0 && grandTotalVal > 0) {
        resolvedPaidAmount = grandTotalVal;
      }
      if (resolvedPaidAmount >= grandTotalVal && grandTotalVal > 0) {
        resolvedPaymentStatus = 'PAID';
      } else if (resolvedPaidAmount > 0 && resolvedPaidAmount < grandTotalVal) {
        resolvedPaymentStatus = 'PARTIALLY_PAID';
      } else if (resolvedPaidAmount === 0) {
        resolvedPaymentStatus = 'UNPAID';
      }

      const po = await tx.rawMaterialPO.create({
        data: {
          referenceNo,
          rmId: parsedData.rmId,
          name: parsedData.name,
          quantity: parsedData.quantity,
          amount: parsedData.amount,
          uomId: resolvedUomId,
          expectedDelivery: parseDateSafe(parsedData.expectedDelivery) || new Date(),
          expiryDate: resolvedExpiryDate,
          weight: parsedData.weight || (Array.isArray(parsedData.items) && parsedData.items[0]?.weight ? parsedData.items[0].weight : null),
          mfgBatchNo: parsedData.mfgBatchNo || (Array.isArray(parsedData.items) && parsedData.items[0]?.mfgBatchNo ? parsedData.items[0].mfgBatchNo : null),
          batchQuantity: resolvedBatchQuantity,
          mfgDate: parseDateSafe(parsedData.mfgDate) || (Array.isArray(parsedData.items) && parsedData.items[0]?.mfgDate ? parseDateSafe(parsedData.items[0].mfgDate) : null),
          expDate: parseDateSafe(parsedData.expDate) || (resolvedExpiryDate || null),
          supplierId: parsedData.supplierId,
          status: initialPoStatus,
          deliveredStatus: initialPoStatus === 'RECEIVED' ? 'FULLY_DELIVERED' : 'PENDING',
          totalReceivedQty: initialPoStatus === 'RECEIVED' ? parsedData.quantity : 0,
          createdBy: req.user.id,
          subtotal: parsedData.subtotal || 0,
          orderTax: parsedData.orderTax || 0,
          discount: parsedData.discount || 0,
          shipping: parsedData.shipping || 0,
          otherCharges: parsedData.otherCharges || 0,
          cgst: parsedData.cgst || 0,
          sgst: parsedData.sgst || 0,
          igst: parsedData.igst || 0,
          grandTotal: parsedData.grandTotal || 0,
          items: Array.isArray(parsedData.items) ? parsedData.items.map(item => ({
            ...item,
            batchQuantity: Array.isArray(item.batches) && item.batches[0]
              ? (parseFloat(item.batches[0].batchQuantity ?? item.batches[0].quantity) || null)
              : (item.batchQuantity ? parseFloat(item.batchQuantity) : null),
            mfgDate: item.mfgDate ? (parseDateSafe(item.mfgDate)?.toISOString().split('T')[0] || item.mfgDate) : null,
            expDate: item.expDate ? (parseDateSafe(item.expDate)?.toISOString().split('T')[0] || item.expDate) : null,
            batches: Array.isArray(item.batches) ? item.batches.map(b => ({
              ...b,
              quantity: parseFloat(b.quantity ?? b.batchQuantity) || 0,
              batchQuantity: parseFloat(b.batchQuantity ?? b.quantity) || 0,
              weight: b.weight || null,
              mfgBatchNo: b.mfgBatchNo || null,
              mfgDate: b.mfgDate ? (parseDateSafe(b.mfgDate)?.toISOString().split('T')[0] || b.mfgDate) : null,
              expDate: b.expDate ? (parseDateSafe(b.expDate)?.toISOString().split('T')[0] || b.expDate) : null,
            })) : null,
          })) : null,
          notes: parsedData.notes || null,

          // Payment Details
          paymentStatus: resolvedPaymentStatus,
          paidAmount: resolvedPaidAmount,
          paymentMode: parsedData.paymentMode || null,
          paymentRef: parsedData.paymentRef || null,
          paymentImage: parsedData.paymentImage ? savePaymentImageToDisk(parsedData.paymentImage, referenceNo || 'PO') : null,
          paymentNotes: parsedData.paymentNotes || null,
          paymentDate: parsedData.paymentDate ? new Date(parsedData.paymentDate) : (resolvedPaidAmount > 0 ? new Date() : null),

          supplierInvoiceNo: parsedData.supplierInvoiceNo || null,
          supplierInvoiceDate: parsedData.supplierInvoiceDate ? new Date(parsedData.supplierInvoiceDate) : null,
          supplierInvoiceFile: parsedData.supplierInvoiceFile ? saveSupplierInvoiceToDisk(parsedData.supplierInvoiceFile, referenceNo || 'INVOICE') : null,
          transportMode: parsedData.transportMode || 'ROAD',
          transporterName: parsedData.transporterName || null,
          vehicleNumber: parsedData.vehicleNumber || null,
          ewayBillNo: parsedData.ewayBillNo || null,
          ewayBillDate: parsedData.ewayBillDate ? new Date(parsedData.ewayBillDate) : null,
          tillDate: parsedData.tillDate ? new Date(parsedData.tillDate) : null,
        }
      });

      // Synchronize raw material ratePerUnit from PO items if provided
      if (Array.isArray(parsedData.items) && parsedData.items.length > 0) {
        for (const item of parsedData.items) {
          const base = Number(item.unitPrice || 0);
          const gst = item.gstApplicable !== false ? Number(item.gstPercentage || 0) : 0;
          const rateWithGst = Math.round((base * (1 + gst / 100)) * 100) / 100;
          if (rateWithGst > 0 && (item.id || item.rmId)) {
            await tx.rawMaterial.updateMany({
              where: {
                OR: [
                  { id: item.id || '' },
                  { code: item.rmId || '' }
                ]
              },
              data: { ratePerUnit: rateWithGst }
            });
          }
        }
      } else if (parsedData.rmId && parsedData.quantity > 0) {
        const qty = Number(parsedData.quantity);
        const total = Number(parsedData.grandTotal || parsedData.amount || 0);
        const rateWithGst = Math.round((total / qty) * 100) / 100;
        if (rateWithGst > 0) {
          await tx.rawMaterial.updateMany({
            where: {
              OR: [
                { id: parsedData.rmId },
                { code: parsedData.rmId }
              ]
            },
            data: { ratePerUnit: rateWithGst }
          });
        }
      }

      // If created from an RM Quotation, mark quotation status as CONVERTED and prevent duplicate conversions
      if (parsedData.quotationId) {
        const existingQuote = await tx.rMQuotation.findUnique({
          where: { id: parsedData.quotationId }
        });

        if (existingQuote && existingQuote.status === 'CONVERTED') {
          const err = new Error('This quotation has already been converted into a Purchase Order.');
          err.statusCode = 409;
          throw err;
        }

        await tx.rMQuotation.update({
          where: { id: parsedData.quotationId },
          data: { status: 'CONVERTED' }
        });
      }

      // If status is RECEIVED, execute direct receipt, batch creation, and inventory update
      if (targetStatus === 'RECEIVED') {
        const fullPo = await tx.rawMaterialPO.findUnique({
          where: { id: po.id },
          include: { supplier: true, uom: true }
        });
        await receivePOAndProcess({ po: fullPo, reqUserId: req.user.id, tx });
        return await tx.rawMaterialPO.findUnique({
          where: { id: po.id },
          include: { supplier: true, uom: true }
        });
      }

      return po;
    });

    const actualUom = await prisma.uOM.findUnique({ where: { id: resolvedUomId } });

    try {
      await workflowNotifications.triggerPOCreated({
        rmId: parsedData.rmId,
        rmName: parsedData.name,
        quantity: parsedData.quantity,
        uom: actualUom ? actualUom.abbreviation : 'units',
        amount: parsedData.amount,
        expectedDeliveryDate: new Date(parsedData.expectedDelivery).toLocaleDateString('en-GB'),
        poId: createdPO.id,
        referenceNo: createdPO.referenceNo,
        actorName: req.user.name || 'User',
        actorId: req.user.id,
        actorRole: req.user.role
      });
    } catch (notifErr) {
      console.error('Failed to trigger PO_CREATED notification:', notifErr);
    }

    if (res.locals) res.locals.recordId = createdPO.id;
    res.status(201).json(createdPO);
  } catch (error) {
    if (error instanceof z.ZodError) {
      console.error('[createPO Validation Error]:', formatZodError(error));
      return res.status(400).json({ error: formatZodError(error), details: error.issues || error.errors });
    }
    if (error.code === 'P2000') {
        return res.status(400).json({ error: "Value too long for database. Check RM ID length." });
    }
    if (error.code === 'P2002') {
        return res.status(409).json({ error: "A unique constraint failed (likely rmId unique constraint in PO table). Remove @unique from rmId in schema." });
    }
    next(error);
  }
};

const updatePOSchema = z.object({
  status: z.enum(['PENDING', 'ORDERED', 'RECEIVED', 'DRAFT']).optional(),
  rmId: z.string().trim().optional(),
  name: z.string().min(2).optional(),
  quantity: z.coerce.number().positive().optional(),
  amount: z.coerce.number().nonnegative().optional(),
  uomId: z.string().min(1).optional(),
  expectedDelivery: z.string().min(1).optional(),
  supplierId: z.string().uuid().nullable().optional().or(z.literal('')),
  
  // Financial details
  subtotal: z.coerce.number().optional(),
  orderTax: z.coerce.number().optional(),
  discount: z.coerce.number().optional(),
  shipping: z.coerce.number().optional(),
  otherCharges: z.coerce.number().optional(),
  cgst: z.coerce.number().optional(),
  sgst: z.coerce.number().optional(),
  igst: z.coerce.number().optional(),
  grandTotal: z.coerce.number().optional(),
  items: z.any().optional(),
  notes: z.string().nullable().optional(),
  expiryDate: z.string().nullable().optional(),
  weight: z.string().nullable().optional(),
  mfgBatchNo: z.string().nullable().optional(),
  batchQuantity: z.coerce.number().nullable().optional(),
  mfgDate: z.string().nullable().optional(),
  expDate: z.string().nullable().optional(),

  // Supplier Invoice & Logistics / E-Way Bill Details
  supplierInvoiceNo: z.string().trim().nullable().optional(),
  supplierInvoiceDate: z.string().nullable().optional(),
  supplierInvoiceFile: z.string().trim().nullable().optional(),
  transportMode: z.string().trim().nullable().optional(),
  transporterName: z.string().trim().nullable().optional(),
  vehicleNumber: z.string().trim().nullable().optional(),
  ewayBillNo: z.string().trim().nullable().optional(),
  ewayBillDate: z.string().nullable().optional(),
  tillDate: z.string().nullable().optional(),

  // Payment Details
  paymentStatus: z.string().trim().nullable().optional(),
  paidAmount: z.coerce.number().nonnegative().optional(),
  paymentMode: z.string().trim().nullable().optional(),
  paymentRef: z.string().trim().nullable().optional(),
  paymentImage: z.string().trim().nullable().optional(),
  paymentNotes: z.string().trim().nullable().optional(),
  paymentDate: z.string().nullable().optional(),
  paymentHistory: z.array(z.any()).optional(),
});

exports.updatePO = async (req, res, next) => {
  try {
    const { id } = req.params;

    const existing = await prisma.rawMaterialPO.findUnique({
      where: { id },
      include: {
        uom: true,
        supplier: true,
        user: { select: { name: true, email: true, role: true } }
      }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Purchase Order not found' });
    }

    if (req.user.role === 'PURCHASE_ACCOUNTANT' && existing.createdBy !== req.user.id) {
      return res.status(403).json({ error: 'You can only edit your own purchase orders.' });
    }

    // Clean up any residual GRNs, batches, or lab tests if PO was previously received or has ghost records
    await cleanupPOReceiptsAndBatches({ poId: id, tx: prisma });

    const parsedData = updatePOSchema.parse(req.body);
    if (parsedData.items !== undefined) {
      const batchError = validatePOBatches(parsedData.items);
      if (batchError) {
        return res.status(400).json({ error: batchError });
      }
    }

    let resolvedUomId = existing.uomId;
    if (parsedData.uomId) {
      resolvedUomId = await resolveUomId(parsedData.uomId);
      if (!resolvedUomId) {
        return res.status(400).json({ error: 'Invalid UOM provided' });
      }
    }

    const updateData = {};

    if (parsedData.status !== undefined) {
      let resolvedStatus = parsedData.status;
      if (resolvedStatus === 'DRAFT') resolvedStatus = 'PENDING';
      updateData.status = resolvedStatus;
      if (resolvedStatus === 'ORDERED' || resolvedStatus === 'PENDING') {
        updateData.deliveredStatus = 'PENDING';
        updateData.totalReceivedQty = 0;
      } else if (resolvedStatus === 'RECEIVED') {
        updateData.deliveredStatus = 'FULLY_DELIVERED';
        updateData.totalReceivedQty = parsedData.quantity !== undefined ? parsedData.quantity : existing.quantity;
      }
    } else if (existing.status === 'RECEIVED') {
      // Revert into ORDERED when updated from a received state
      updateData.status = 'ORDERED';
      updateData.deliveredStatus = 'PENDING';
      updateData.totalReceivedQty = 0;
    }
    if (parsedData.rmId !== undefined) {
      updateData.rmId = parsedData.rmId;
      await prisma.idRegistry.upsert({
        where: { id: parsedData.rmId },
        update: { status: 'ACTIVE' },
        create: {
          id: parsedData.rmId,
          status: 'ACTIVE',
          createdBy: req.user.id
        }
      });
    }
    if (parsedData.name !== undefined) updateData.name = parsedData.name;
    if (parsedData.quantity !== undefined) updateData.quantity = parsedData.quantity;
    if (parsedData.amount !== undefined) updateData.amount = parsedData.amount;
    if (parsedData.expectedDelivery !== undefined) updateData.expectedDelivery = new Date(parsedData.expectedDelivery);
    if (parsedData.expiryDate !== undefined) {
      updateData.expiryDate = parsedData.expiryDate ? new Date(parsedData.expiryDate) : null;
    } else if (Array.isArray(parsedData.items) && parsedData.items[0]?.expDate) {
      updateData.expiryDate = new Date(parsedData.items[0].expDate);
    }
    if (parsedData.weight !== undefined) {
      updateData.weight = parsedData.weight || null;
    } else if (Array.isArray(parsedData.items) && parsedData.items[0]?.weight) {
      updateData.weight = parsedData.items[0].weight || null;
    }
    if (parsedData.mfgBatchNo !== undefined) {
      updateData.mfgBatchNo = parsedData.mfgBatchNo || null;
    } else if (Array.isArray(parsedData.items) && parsedData.items[0]?.mfgBatchNo) {
      updateData.mfgBatchNo = parsedData.items[0].mfgBatchNo || null;
    }
    if (parsedData.batchQuantity !== undefined) {
      updateData.batchQuantity = parsedData.batchQuantity || null;
    } else if (Array.isArray(parsedData.items) && parsedData.items[0]?.batches?.[0]?.batchQuantity !== undefined) {
      updateData.batchQuantity = parseFloat(parsedData.items[0].batches[0].batchQuantity) || null;
    } else if (Array.isArray(parsedData.items) && parsedData.items[0]?.batches?.[0]?.quantity !== undefined) {
      updateData.batchQuantity = parseFloat(parsedData.items[0].batches[0].quantity) || null;
    } else if (Array.isArray(parsedData.items) && parsedData.items[0]?.batchQuantity !== undefined) {
      updateData.batchQuantity = parseFloat(parsedData.items[0].batchQuantity) || null;
    }
    if (parsedData.mfgDate !== undefined) {
      updateData.mfgDate = parseDateSafe(parsedData.mfgDate);
    } else if (Array.isArray(parsedData.items) && parsedData.items[0]?.mfgDate) {
      updateData.mfgDate = parseDateSafe(parsedData.items[0].mfgDate);
    }
    if (parsedData.expDate !== undefined) {
      updateData.expDate = parseDateSafe(parsedData.expDate);
    } else if (Array.isArray(parsedData.items) && parsedData.items[0]?.expDate) {
      updateData.expDate = parseDateSafe(parsedData.items[0].expDate);
    }
    if (parsedData.supplierId !== undefined) updateData.supplierId = parsedData.supplierId || null;
    if (parsedData.uomId !== undefined) updateData.uomId = resolvedUomId;
    if (parsedData.subtotal !== undefined) updateData.subtotal = parsedData.subtotal;
    if (parsedData.orderTax !== undefined) updateData.orderTax = parsedData.orderTax;
    if (parsedData.discount !== undefined) updateData.discount = parsedData.discount;
    if (parsedData.shipping !== undefined) updateData.shipping = parsedData.shipping;
    if (parsedData.otherCharges !== undefined) updateData.otherCharges = parsedData.otherCharges;
    if (parsedData.cgst !== undefined) updateData.cgst = parsedData.cgst;
    if (parsedData.sgst !== undefined) updateData.sgst = parsedData.sgst;
    if (parsedData.igst !== undefined) updateData.igst = parsedData.igst;
    if (parsedData.grandTotal !== undefined) updateData.grandTotal = parsedData.grandTotal;
    if (parsedData.items !== undefined) {
      updateData.items = Array.isArray(parsedData.items) ? parsedData.items.map(item => ({
        ...item,
        batchQuantity: Array.isArray(item.batches) && item.batches[0]
          ? (parseFloat(item.batches[0].batchQuantity ?? item.batches[0].quantity) || null)
          : (item.batchQuantity ? parseFloat(item.batchQuantity) : null),
        mfgDate: item.mfgDate ? (parseDateSafe(item.mfgDate)?.toISOString().split('T')[0] || item.mfgDate) : null,
        expDate: item.expDate ? (parseDateSafe(item.expDate)?.toISOString().split('T')[0] || item.expDate) : null,
        batches: Array.isArray(item.batches) ? item.batches.map(b => ({
          ...b,
          quantity: parseFloat(b.quantity ?? b.batchQuantity) || 0,
          batchQuantity: parseFloat(b.batchQuantity ?? b.quantity) || 0,
          weight: b.weight || null,
          mfgBatchNo: b.mfgBatchNo || null,
          mfgDate: b.mfgDate ? (parseDateSafe(b.mfgDate)?.toISOString().split('T')[0] || b.mfgDate) : null,
          expDate: b.expDate ? (parseDateSafe(b.expDate)?.toISOString().split('T')[0] || b.expDate) : null,
        })) : null,
      })) : parsedData.items;
    }
    if (parsedData.notes !== undefined) updateData.notes = parsedData.notes || null;

    if (parsedData.supplierInvoiceNo !== undefined) updateData.supplierInvoiceNo = parsedData.supplierInvoiceNo || null;
    if (parsedData.supplierInvoiceDate !== undefined) updateData.supplierInvoiceDate = parsedData.supplierInvoiceDate ? new Date(parsedData.supplierInvoiceDate) : null;
    if (parsedData.supplierInvoiceFile !== undefined) {
      if (parsedData.supplierInvoiceFile) {
        updateData.supplierInvoiceFile = saveSupplierInvoiceToDisk(
          parsedData.supplierInvoiceFile,
          existing.referenceNo || existing.id,
          existing.supplierInvoiceFile
        );
      } else {
        if (existing.supplierInvoiceFile) {
          deletePaymentImageFromDisk(existing.supplierInvoiceFile);
        }
        updateData.supplierInvoiceFile = null;
      }
    }
    if (parsedData.transportMode !== undefined) updateData.transportMode = parsedData.transportMode || 'ROAD';
    if (parsedData.transporterName !== undefined) updateData.transporterName = parsedData.transporterName || null;
    if (parsedData.vehicleNumber !== undefined) updateData.vehicleNumber = parsedData.vehicleNumber || null;
    if (parsedData.ewayBillNo !== undefined) updateData.ewayBillNo = parsedData.ewayBillNo || null;
    if (parsedData.ewayBillDate !== undefined) updateData.ewayBillDate = parsedData.ewayBillDate ? new Date(parsedData.ewayBillDate) : null;
    if (parsedData.tillDate !== undefined) updateData.tillDate = parsedData.tillDate ? new Date(parsedData.tillDate) : null;

    // Payment Details
    if (parsedData.paymentStatus !== undefined || parsedData.paidAmount !== undefined) {
      const grandTotalVal = Number(parsedData.grandTotal !== undefined ? parsedData.grandTotal : (existing.grandTotal || existing.amount || 0));
      let resolvedPaidAmount = parsedData.paidAmount !== undefined ? Number(parsedData.paidAmount) : Number(existing.paidAmount || 0);
      let resolvedPaymentStatus = parsedData.paymentStatus || existing.paymentStatus || 'UNPAID';
      const upperPay = resolvedPaymentStatus.toUpperCase();
      if (upperPay === 'PENDING' || upperPay === 'DRAFT' || upperPay === 'DUE') resolvedPaymentStatus = 'UNPAID';
      else if (upperPay === 'PARTIAL') resolvedPaymentStatus = 'PARTIALLY_PAID';
      else if (upperPay === 'PAID') resolvedPaymentStatus = 'PAID';
      else if (upperPay === 'UNPAID') resolvedPaymentStatus = 'UNPAID';
      else resolvedPaymentStatus = upperPay;

      if (resolvedPaidAmount >= grandTotalVal && grandTotalVal > 0) {
        resolvedPaymentStatus = 'PAID';
      } else if (resolvedPaidAmount > 0 && resolvedPaidAmount < grandTotalVal) {
        resolvedPaymentStatus = 'PARTIALLY_PAID';
      } else if (resolvedPaidAmount === 0) {
        resolvedPaymentStatus = 'UNPAID';
      }
      updateData.paymentStatus = resolvedPaymentStatus;
      updateData.paidAmount = resolvedPaidAmount;
    }
    if (parsedData.paymentMode !== undefined) updateData.paymentMode = parsedData.paymentMode || null;
    if (parsedData.paymentRef !== undefined) updateData.paymentRef = parsedData.paymentRef || null;
    if (parsedData.paymentImage !== undefined) {
      if (parsedData.paymentImage) {
        updateData.paymentImage = savePaymentImageToDisk(parsedData.paymentImage, existing.referenceNo || existing.id, existing.paymentImage);
      } else {
        if (existing.paymentImage) {
          deletePaymentImageFromDisk(existing.paymentImage, existing.referenceNo || existing.id);
        }
        updateData.paymentImage = null;
      }
    }
    if (parsedData.paymentNotes !== undefined) updateData.paymentNotes = parsedData.paymentNotes || null;
    if (parsedData.paymentDate !== undefined) updateData.paymentDate = parsedData.paymentDate ? new Date(parsedData.paymentDate) : null;
    if (parsedData.paymentHistory !== undefined) {
      updateData.paymentHistory = parsedData.paymentHistory.map((item, idx) => {
        const itemAmount = Number(item.amount || 0);
        const itemKey = item.id || `inst_${Date.now()}_${idx}`;
        let itemImg = item.paymentImage || null;
        if (itemImg && itemImg.startsWith('data:')) {
          itemImg = savePaymentImageToDisk(itemImg, existing.referenceNo || existing.id, null, itemKey);
        }
        return {
          id: itemKey,
          amount: Math.round(itemAmount * 100) / 100,
          paymentDate: item.paymentDate ? new Date(item.paymentDate).toISOString() : new Date().toISOString(),
          paymentMode: item.paymentMode || 'BANK_TRANSFER',
          paymentRef: item.paymentRef || null,
          paymentImage: itemImg,
          paymentNotes: item.paymentNotes || null,
          createdAt: item.createdAt || new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
      });
    }

    const oldSnapshot = {
      referenceNo: existing.referenceNo,
      rmId: existing.rmId,
      name: existing.name,
      quantity: Number(existing.quantity),
      amount: Number(existing.amount),
      uomId: existing.uomId,
      uomName: existing.uom ? `${existing.uom.name} (${existing.uom.abbreviation})` : null,
      expectedDelivery: existing.expectedDelivery,
      supplierId: existing.supplierId,
      supplierName: existing.supplier ? existing.supplier.name : null,
      status: existing.status,
      createdBy: existing.createdBy,
      createdByName: existing.user ? existing.user.name : null,
      createdAt: existing.createdAt,
    };

    const updatedPO = await prisma.rawMaterialPO.update({
      where: { id },
      data: updateData,
      include: {
        uom: true,
        supplier: true,
        user: { select: { name: true, email: true, role: true } }
      }
    });

    const newSnapshot = {
      referenceNo: updatedPO.referenceNo,
      rmId: updatedPO.rmId,
      name: updatedPO.name,
      quantity: Number(updatedPO.quantity),
      amount: Number(updatedPO.amount),
      uomId: updatedPO.uomId,
      uomName: updatedPO.uom ? `${updatedPO.uom.name} (${updatedPO.uom.abbreviation})` : null,
      expectedDelivery: updatedPO.expectedDelivery,
      supplierId: updatedPO.supplierId,
      supplierName: updatedPO.supplier ? updatedPO.supplier.name : null,
      status: updatedPO.status,
      createdBy: updatedPO.createdBy,
      createdByName: updatedPO.user ? updatedPO.user.name : null,
      updatedAt: updatedPO.updatedAt,
      editedBy: req.user.id,
      editedByName: req.user.name || req.user.email,
      editedByRole: req.user.role,
    };

    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || 'unknown';
    await prisma.auditLog.create({
      data: {
        userId: req.user.id,
        action: 'UPDATE',
        tableName: 'RawMaterialPO',
        recordId: id,
        oldValue: oldSnapshot,
        newValue: newSnapshot,
        ip: clientIp,
      }
    });

    // Synchronize raw material ratePerUnit from updated PO items if provided
    if (Array.isArray(parsedData.items) && parsedData.items.length > 0) {
      for (const item of parsedData.items) {
        const base = Number(item.unitPrice || 0);
        const gst = item.gstApplicable !== false ? Number(item.gstPercentage || 0) : 0;
        const rateWithGst = Math.round((base * (1 + gst / 100)) * 100) / 100;
        if (rateWithGst > 0 && (item.id || item.rmId)) {
          await prisma.rawMaterial.updateMany({
            where: {
              OR: [
                { id: item.id || '' },
                { code: item.rmId || '' }
              ]
            },
            data: { ratePerUnit: rateWithGst }
          });
        }
      }
    } else if (updatedPO.rmId && updatedPO.quantity > 0) {
      const qty = Number(updatedPO.quantity);
      const total = Number(updatedPO.grandTotal || updatedPO.amount || 0);
      const rateWithGst = Math.round((total / qty) * 100) / 100;
      if (rateWithGst > 0) {
        await prisma.rawMaterial.updateMany({
          where: {
            OR: [
              { id: updatedPO.rmId },
              { code: updatedPO.rmId }
            ]
          },
          data: { ratePerUnit: rateWithGst }
        });
      }
    }

    try {
      await workflowNotifications.triggerPOUpdated?.({
        poId: id,
        referenceNo: updatedPO.referenceNo,
        rmId: updatedPO.rmId,
        rmName: updatedPO.name,
        actorName: req.user.name || 'User',
        actorId: req.user.id,
        actorRole: req.user.role,
        changes: updateData,
      });
    } catch (notifErr) {
      console.error('Failed to trigger PO_UPDATED notification:', notifErr.message);
    }

    if (updatedPO.status === 'RECEIVED') {
      const fullPo = await prisma.rawMaterialPO.findUnique({
        where: { id },
        include: { supplier: true, uom: true }
      });
      await receivePOAndProcess({ po: fullPo, reqUserId: req.user.id });
    }

    const finalPO = await prisma.rawMaterialPO.findUnique({
      where: { id },
      include: {
        uom: true,
        supplier: true,
        user: { select: { name: true, email: true, role: true } },
        inventoryBatches: { include: { uom: true } },
        grnReceives: { include: { items: true, inventoryBatches: true } }
      }
    });

    res.json(finalPO || updatedPO);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: formatZodError(error), details: error.issues || error.errors });
    }
    next(error);
  }
};

exports.deletePO = async (req, res, next) => {
  try {
    const po = await prisma.rawMaterialPO.findUnique({
      where: { id: req.params.id }
    });

    if (!po) {
      return res.status(404).json({ error: 'Purchase Order not found' });
    }

    if (po.status !== 'PENDING' && po.status !== 'DRAFT') {
      return res.status(409).json({ error: 'Cannot delete after GRN' });
    }

    if (req.user.role === 'PURCHASE_ACCOUNTANT' && po.createdBy !== req.user.id) {
      return res.status(403).json({ error: 'You can only delete your own purchase orders.' });
    }

    if (po.paymentImage) {
      deletePaymentImageFromDisk(po.paymentImage, po.referenceNo || po.id);
    }
    if (po.supplierInvoiceFile) {
      deletePaymentImageFromDisk(po.supplierInvoiceFile);
    }

    await prisma.$transaction(async (tx) => {
      await cleanupPOReceiptsAndBatches({ poId: req.params.id, tx });

      await tx.rawMaterialPO.update({
        where: { id: req.params.id },
        data: {
          status: 'DELETED',
          deletedAt: new Date()
        }
      });

      const otherPOs = await tx.rawMaterialPO.findFirst({
        where: { rmId: po.rmId, status: { not: 'DELETED' }, id: { not: req.params.id } }
      });

      if (!otherPOs) {
        await tx.idRegistry.update({
          where: { id: po.rmId },
          data: { status: 'DELETED' }
        });
      }
    });

    try {
      await workflowNotifications.triggerPOCancelled({
        poId: po.id,
        rmId: po.rmId,
        rmName: po.name,
        cancelReason: 'Cancelled by user', 
        actorName: req.user.name || 'User',
        actorId: req.user.id,
        actorRole: req.user.role
      });
    } catch (notifErr) {
      console.error('Failed to trigger PO_CANCELLED notification:', notifErr);
    }

    res.json({ message: 'Purchase Order deleted successfully' });
  } catch (error) {
    next(error);
  }
};

exports.getUOMs = async (req, res, next) => {
  try {
    const { rawMaterialId } = req.query;

    if (rawMaterialId) {
      const rawMaterial = await prisma.rawMaterial.findUnique({
        where: { id: rawMaterialId },
        include: { uoms: true }
      });

      if (!rawMaterial) {
        return res.status(404).json({ error: 'Raw Material not found' });
      }

      if (rawMaterial.uoms?.length > 0) {
        return res.json(rawMaterial.uoms);
      }

      const normalizedUnits = [rawMaterial.unitId, rawMaterial.consumptionUnit]
        .filter(Boolean)
        .map(u => u.trim().toLowerCase());

      if (normalizedUnits.length > 0) {
        const matchedUoms = await prisma.uOM.findMany({
          where: {
            isActive: true,
            OR: normalizedUnits.map((normalizedUnit) => ({
              abbreviation: { equals: normalizedUnit, mode: 'insensitive' },
            })).concat(normalizedUnits.map((normalizedUnit) => ({
              name: { equals: normalizedUnit, mode: 'insensitive' },
            })))
          },
          orderBy: { name: 'asc' }
        });
        if (matchedUoms.length > 0) {
          return res.json(matchedUoms);
        }
      }
    }

    const uoms = await prisma.uOM.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' }
    });
    res.json(uoms);
  } catch (error) {
    next(error);
  }
};

const createUOMSchema = z.object({
  name: z.string().min(2),
  abbreviation: z.string().min(1),
});

exports.createUOM = async (req, res, next) => {
  try {
    const parsedData = createUOMSchema.parse(req.body);
    const newUOM = await prisma.uOM.create({
      data: {
        name: parsedData.name,
        abbreviation: parsedData.abbreviation,
        isActive: true,
      }
    });
    res.status(201).json(newUOM);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: formatZodError(error), details: error.issues || error.errors });
    }
    next(error);
  }
};

exports.generateWasteReference = async (req, res, next) => {
  try {
    const candidateId = await generateReferenceNo(prisma, 'RMWaste', 'RMW');
    res.json({ candidateId });
  } catch (error) {
    next(error);
  }
};

exports.getWastes = async (req, res, next) => {
  try {
    const wastes = await prisma.rMWaste.findMany({
      include: {
        items: {
          include: { rawMaterial: true, uom: true }
        },
        responsibleUser: { select: { name: true } },
        creatorUser: { select: { name: true } }
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json(wastes);
  } catch (error) {
    next(error);
  }
};

const createRMWasteSchema = z.object({
  date: z.string().min(1),
  totalLoss: z.coerce.number().nonnegative(),
  note: z.string().optional(),
  responsibleId: z.string().uuid(),
  items: z.array(z.object({
    rawMaterialId: z.string().uuid(),
    quantity: z.coerce.number().positive(),
    uomId: z.string().min(1),
    lossAmount: z.coerce.number().nonnegative(),
    batchId: z.string().nullable().optional(),
    batchNumber: z.string().nullable().optional(),
    mfgBatchNo: z.string().nullable().optional(),
    mfgDate: z.string().nullable().optional(),
    expiryDate: z.string().nullable().optional(),
    weight: z.string().nullable().optional(),
    remarks: z.string().nullable().optional(),
  })).min(1)
});

exports.createWaste = async (req, res, next) => {
  try {
    const parsedData = createRMWasteSchema.parse(req.body);
    
    const itemsWithResolvedUoms = await Promise.all(parsedData.items.map(async (item) => {
      const resolvedUomId = await resolveUomId(item.uomId);
      if (!resolvedUomId) {
        throw new z.ZodError([{ path: ['items', 'uomId'], message: `Invalid UOM provided: ${item.uomId}` }]);
      }
      return { ...item, uomId: resolvedUomId };
    }));

    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || '127.0.0.1';

    const waste = await prisma.$transaction(async (tx) => {
      const referenceNo = await generateReferenceNo(tx, 'RMWaste', 'RMW');
      
      const newWaste = await tx.rMWaste.create({
        data: {
          referenceNo,
          date: new Date(parsedData.date),
          totalLoss: parsedData.totalLoss,
          note: parsedData.note,
          responsibleId: parsedData.responsibleId,
          createdBy: req.user.id,
          items: {
            create: itemsWithResolvedUoms.map(item => ({
              rawMaterialId: item.rawMaterialId,
              quantity: item.quantity,
              uomId: item.uomId,
              lossAmount: item.lossAmount,
              batchId: item.batchId || null,
              batchNumber: item.batchNumber ? item.batchNumber.trim() : null,
              mfgBatchNo: item.mfgBatchNo ? item.mfgBatchNo.trim() : null,
              mfgDate: parseDateSafe(item.mfgDate),
              expiryDate: parseDateSafe(item.expiryDate),
              weight: item.weight ? item.weight.trim() : null,
              remarks: item.remarks ? item.remarks.trim() : null,
            }))
          }
        },
        include: { items: { include: { rawMaterial: true, uom: true } } }
      });

      // Update RawMaterial currentStock & InventoryBatch for each item
      for (const item of itemsWithResolvedUoms) {
        const rm = await tx.rawMaterial.update({
          where: { id: item.rawMaterialId },
          data: { currentStock: { decrement: item.quantity } }
        });

        // If batch is specified, update InventoryBatch netQty & wastedQty
        if (item.batchId || item.batchNumber) {
          const batchWhere = item.batchId 
            ? { id: item.batchId }
            : { batchNumber: item.batchNumber.trim() };

          const batch = await tx.inventoryBatch.findFirst({ where: batchWhere });
          if (batch) {
            const currentNet = Number(batch.netQty || 0);
            const currentWasted = Number(batch.wastedQty || 0);
            const newWasted = currentWasted + Number(item.quantity);
            const newNet = Math.max(0, currentNet - Number(item.quantity));
            const newStatus = newNet <= 0 ? 'WASTED' : batch.status;

            await tx.inventoryBatch.update({
              where: { id: batch.id },
              data: {
                netQty: newNet,
                wastedQty: newWasted,
                status: newStatus,
              }
            });
          }
        }

        // Trigger RM low stock alert if threshold crossed
        if (Number(rm.currentStock) <= Number(rm.alertLevel)) {
          await workflowNotifications.triggerRMLowStockAlert?.({
            rmId: rm.id,
            rmName: rm.name,
            currentStock: rm.currentStock,
            reorderLevel: rm.alertLevel
          });
        }
      }

      // Insert Audit Log entry
      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'RM_WASTE_CREATED',
          tableName: 'RMWaste',
          recordId: newWaste.id,
          oldValue: undefined,
          newValue: {
            referenceNo,
            totalLoss: parsedData.totalLoss,
            note: parsedData.note,
            items: itemsWithResolvedUoms.map(i => ({
              rawMaterialId: i.rawMaterialId,
              quantity: i.quantity,
              batchNumber: i.batchNumber,
              lossAmount: i.lossAmount
            }))
          },
          ip: typeof clientIp === 'string' ? clientIp.slice(0, 45) : '127.0.0.1',
        }
      });

      return newWaste;
    });

    // Workflow Notification Dispatch
    try {
      for (const item of waste.items) {
        await workflowNotifications.triggerRMWasteLogged?.({
          wasteId: waste.id,
          referenceNo: waste.referenceNo,
          rmName: item.rawMaterial?.name || 'Raw Material',
          quantity: Number(item.quantity),
          uom: item.uom?.abbreviation || item.uom?.name || 'Units',
          lossAmount: Number(item.lossAmount),
          batchNumber: item.batchNumber,
          actorName: req.user.name || 'Supervisor',
          actorId: req.user.id,
          actorRole: req.user.role,
        });
      }
    } catch (notifErr) {
      console.error('[NOTIF WARNING] Failed to send waste notification:', notifErr.message);
    }

    res.status(201).json(waste);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: formatZodError(error), details: error.issues || error.errors });
    }
    next(error);
  }
};

exports.getWasteById = async (req, res, next) => {
  try {
    const waste = await prisma.rMWaste.findUnique({
      where: { id: req.params.id },
      include: {
        items: {
          include: { rawMaterial: true, uom: true }
        },
        responsibleUser: { select: { name: true, role: true } },
        creatorUser: { select: { name: true, role: true } }
      }
    });
    if (!waste) {
      return res.status(404).json({ error: 'RM Waste not found' });
    }
    res.json(waste);
  } catch (error) {
    next(error);
  }
};

exports.updateWaste = async (req, res, next) => {
  try {
    const { id } = req.params;
    const existing = await prisma.rMWaste.findUnique({
      where: { id },
      include: { items: true }
    });
    if (!existing) {
      return res.status(404).json({ error: 'RM Waste not found' });
    }

    const parsedData = createRMWasteSchema.parse(req.body);

    const itemsWithResolvedUoms = await Promise.all(parsedData.items.map(async (item) => {
      const resolvedUomId = await resolveUomId(item.uomId);
      if (!resolvedUomId) {
        throw new z.ZodError([{ path: ['items', 'uomId'], message: `Invalid UOM provided: ${item.uomId}` }]);
      }
      return { ...item, uomId: resolvedUomId };
    }));

    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || '127.0.0.1';

    const updatedWaste = await prisma.$transaction(async (tx) => {
      // 1. Revert previous deductions on RawMaterial and InventoryBatch
      for (const oldItem of existing.items) {
        await tx.rawMaterial.update({
          where: { id: oldItem.rawMaterialId },
          data: { currentStock: { increment: oldItem.quantity } }
        });

        if (oldItem.batchId || oldItem.batchNumber) {
          const batchWhere = oldItem.batchId 
            ? { id: oldItem.batchId }
            : { batchNumber: oldItem.batchNumber };
          const batch = await tx.inventoryBatch.findFirst({ where: batchWhere });
          if (batch) {
            const currentNet = Number(batch.netQty || 0);
            const currentWasted = Number(batch.wastedQty || 0);
            const restoredNet = currentNet + Number(oldItem.quantity);
            const restoredWasted = Math.max(0, currentWasted - Number(oldItem.quantity));
            await tx.inventoryBatch.update({
              where: { id: batch.id },
              data: {
                netQty: restoredNet,
                wastedQty: restoredWasted,
                status: 'AVAILABLE'
              }
            });
          }
        }
      }

      // 2. Update waste docket and items
      const waste = await tx.rMWaste.update({
        where: { id },
        data: {
          date: new Date(parsedData.date),
          totalLoss: parsedData.totalLoss,
          note: parsedData.note,
          responsibleId: parsedData.responsibleId,
          items: {
            deleteMany: {},
            create: itemsWithResolvedUoms.map(item => ({
              rawMaterialId: item.rawMaterialId,
              quantity: item.quantity,
              uomId: item.uomId,
              lossAmount: item.lossAmount,
              batchId: item.batchId || null,
              batchNumber: item.batchNumber ? item.batchNumber.trim() : null,
              mfgBatchNo: item.mfgBatchNo ? item.mfgBatchNo.trim() : null,
              mfgDate: parseDateSafe(item.mfgDate),
              expiryDate: parseDateSafe(item.expiryDate),
              weight: item.weight ? item.weight.trim() : null,
              remarks: item.remarks ? item.remarks.trim() : null,
            }))
          }
        },
        include: { items: { include: { rawMaterial: true, uom: true } } }
      });

      // 3. Apply new deductions
      for (const item of itemsWithResolvedUoms) {
        const rm = await tx.rawMaterial.update({
          where: { id: item.rawMaterialId },
          data: { currentStock: { decrement: item.quantity } }
        });

        if (item.batchId || item.batchNumber) {
          const batchWhere = item.batchId 
            ? { id: item.batchId }
            : { batchNumber: item.batchNumber.trim() };
          const batch = await tx.inventoryBatch.findFirst({ where: batchWhere });
          if (batch) {
            const currentNet = Number(batch.netQty || 0);
            const currentWasted = Number(batch.wastedQty || 0);
            const newWasted = currentWasted + Number(item.quantity);
            const newNet = Math.max(0, currentNet - Number(item.quantity));
            const newStatus = newNet <= 0 ? 'WASTED' : batch.status;

            await tx.inventoryBatch.update({
              where: { id: batch.id },
              data: {
                netQty: newNet,
                wastedQty: newWasted,
                status: newStatus,
              }
            });
          }
        }
        
        if (Number(rm.currentStock) <= Number(rm.alertLevel)) {
          await workflowNotifications.triggerRMLowStockAlert?.({
            rmId: rm.id,
            rmName: rm.name,
            currentStock: rm.currentStock,
            reorderLevel: rm.alertLevel
          });
        }
      }

      // 4. Audit Log
      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'RM_WASTE_UPDATED',
          tableName: 'RMWaste',
          recordId: waste.id,
          oldValue: {
            totalLoss: existing.totalLoss,
            note: existing.note,
            items: existing.items
          },
          newValue: {
            totalLoss: parsedData.totalLoss,
            note: parsedData.note,
            items: itemsWithResolvedUoms
          },
          ip: typeof clientIp === 'string' ? clientIp.slice(0, 45) : '127.0.0.1',
        }
      });

      return waste;
    });

    res.json(updatedWaste);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: formatZodError(error), details: error.issues || error.errors });
    }
    next(error);
  }
};

exports.deleteWaste = async (req, res, next) => {
  try {
    const existing = await prisma.rMWaste.findUnique({
      where: { id: req.params.id },
      include: { items: true }
    });
    
    if (!existing) {
      return res.status(404).json({ error: 'RM Waste not found' });
    }

    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || '127.0.0.1';
    
    await prisma.$transaction(async (tx) => {
      for (const item of existing.items) {
        await tx.rawMaterial.update({
          where: { id: item.rawMaterialId },
          data: { currentStock: { increment: item.quantity } }
        });

        if (item.batchId || item.batchNumber) {
          const batchWhere = item.batchId 
            ? { id: item.batchId }
            : { batchNumber: item.batchNumber };
          const batch = await tx.inventoryBatch.findFirst({ where: batchWhere });
          if (batch) {
            const currentNet = Number(batch.netQty || 0);
            const currentWasted = Number(batch.wastedQty || 0);
            const restoredNet = currentNet + Number(item.quantity);
            const restoredWasted = Math.max(0, currentWasted - Number(item.quantity));
            await tx.inventoryBatch.update({
              where: { id: batch.id },
              data: {
                netQty: restoredNet,
                wastedQty: restoredWasted,
                status: 'AVAILABLE'
              }
            });
          }
        }
      }
      
      await tx.rMWaste.delete({
        where: { id: req.params.id }
      });

      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'RM_WASTE_DELETED',
          tableName: 'RMWaste',
          recordId: existing.id,
          oldValue: {
            referenceNo: existing.referenceNo,
            totalLoss: existing.totalLoss,
            items: existing.items
          },
          newValue: { deleted: true },
          ip: typeof clientIp === 'string' ? clientIp.slice(0, 45) : '127.0.0.1',
        }
      });
    });
    
    res.json({ message: 'RM Waste deleted successfully and stock restored' });
  } catch (error) {
    next(error);
  }
};

/**
 * Get active inventory batches for a specific Raw Material.
 * Used in RM Waste form to allow selecting batch number with auto-populated details.
 */
exports.getRMBatches = async (req, res, next) => {
  try {
    const { id } = req.params;
    const rm = await prisma.rawMaterial.findFirst({
      where: { OR: [{ id }, { code: id }] }
    });
    if (!rm) return res.status(404).json({ error: 'Raw Material not found' });

    const batches = await prisma.inventoryBatch.findMany({
      where: {
        OR: [
          { rawMaterialId: rm.id },
          { rawMaterialId: rm.code },
          { rawMaterialName: { equals: rm.name, mode: 'insensitive' } }
        ],
        netQty: { gt: 0.0001 },
        status: { notIn: ['DEPLETED', 'EXHAUSTED', 'CONSUMED', 'WASTED'] }
      },
      include: {
        uom: true,
        po: { select: { id: true, referenceNo: true, mfgBatchNo: true, weight: true, supplier: { select: { name: true } } } },
        grn: { select: { id: true, referenceNo: true, receivedDate: true, items: true } }
      },
      orderBy: { expiryDate: 'asc' }
    });

    const formatted = batches.map(b => {
      const grnItem = b.grn?.items?.find(gi => gi.batchNumber === b.batchNumber);
      return {
        id: b.id,
        batchNumber: b.batchNumber,
        netQty: Number(b.netQty || 0),
        receivedQty: Number(b.receivedQty || 0),
        wastedQty: Number(b.wastedQty || 0),
        uom: b.uom ? (b.uom.abbreviation || b.uom.name) : rm.unitId,
        uomId: b.uomId,
        storageLocation: b.storageLocation || 'Main RM Store',
        mfgDate: b.mfgDate || grnItem?.mfgDate || null,
        expiryDate: b.expiryDate || grnItem?.expiryDate || null,
        weight: b.weight || grnItem?.weight || b.po?.weight || '',
        mfgBatchNo: b.mfgBatchNo || grnItem?.mfgBatchNo || b.po?.mfgBatchNo || '',
        supplierName: b.po?.supplier?.name || 'N/A',
        poReferenceNo: b.po?.referenceNo || 'N/A',
        grnReferenceNo: b.grn?.referenceNo || 'N/A',
        ratePerUnit: Number(rm.ratePerUnit || 0),
      };
    });

    res.json(formatted);
  } catch (error) {
    next(error);
  }
};

/**
 * FEFO (First Expired, First Out) & Expiry Engine
 * Returns all Raw Material batches ordered by expiry date with full traceability:
 * - Internal autogenerated batch numbers & split batches (#1, #2, A, B, C)
 * - Weights, Supplier MFG batch numbers, MFG dates, Expiry dates
 * - Lab tested expiry vs Lab exempt PO/GRN expiry resolution
 * - Expiry categorization: EXPIRED (Red), EXPIRING_SOON (Yellow), SAFE (Green)
 * - Summary KPI statistics and Loss value at risk
 */
const DEPLETED_BATCH_STATUSES = new Set(['DEPLETED', 'EXHAUSTED', 'CONSUMED', 'WASTED']);

/**
 * Computes FEFO (First Expired, First Out) active remaining stock & expiry report.
 * Excludes fully used / depleted / zero-quantity batches (netQty <= 0) by default so
 * already-consumed batches like "0 liter / Valued ₹0.00" do not pollute expiry alerts.
 */
async function computeFefoStockReport(query = {}, db = prisma) {
  const {
    search = '',
    category = 'ALL',
    status = 'ALL',
    daysWindow = 'ALL',
    includeDepleted = 'false',
  } = query;

  const showDepleted = String(includeDepleted).toLowerCase() === 'true';

  // 1. Fetch all RawMaterials
  const rawMaterials = await db.rawMaterial.findMany({
    include: {
      category: true,
      uoms: true,
    }
  });

  const rmById = new Map();
  const rmByCode = new Map();
  const rmByName = new Map();
  for (const rm of rawMaterials) {
    rmById.set(rm.id, rm);
    if (rm.code) rmByCode.set(rm.code.toUpperCase(), rm);
    if (rm.name) rmByName.set(rm.name.trim().toLowerCase(), rm);
  }

  // 2. Fetch InventoryBatches (active remaining stock only unless includeDepleted=true)
  const batchQueryOptions = {
    where: showDepleted ? undefined : {
      netQty: { gt: 0.0001 },
      status: { notIn: ['DEPLETED', 'EXHAUSTED', 'CONSUMED', 'WASTED'] },
    },
    include: {
      po: {
        include: {
          supplier: true,
          uom: true
        }
      },
      grn: {
        include: {
          items: true,
          labTest: {
            include: {
              testResults: true,
              tester: { select: { id: true, name: true } }
            }
          },
          receiver: { select: { id: true, name: true } }
        }
      },
      uom: true,
      adder: { select: { id: true, name: true } }
    },
    orderBy: { createdAt: 'desc' }
  };

  const inventoryBatches = await db.inventoryBatch.findMany(batchQueryOptions);

  let dbExcludedDepletedCount = 0;
  if (!showDepleted && typeof db.inventoryBatch.count === 'function') {
    try {
      dbExcludedDepletedCount = await db.inventoryBatch.count({
        where: {
          OR: [
            { netQty: { lte: 0.0001 } },
            { status: { in: ['DEPLETED', 'EXHAUSTED', 'CONSUMED', 'WASTED'] } },
          ]
        }
      });
    } catch (_) {
      dbExcludedDepletedCount = 0;
    }
  }

  let loopExcludedDepletedCount = 0;
  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  const processedBatches = [];

  for (const b of inventoryBatches) {
    const netQty = Number(b.netQty || 0);
    const upperBatchStatus = String(b.status || '').toUpperCase();
    if (!showDepleted && (netQty <= 0.0001 || DEPLETED_BATCH_STATUSES.has(upperBatchStatus))) {
      loopExcludedDepletedCount += 1;
      continue;
    }

    let rm = rmById.get(b.rawMaterialId) ||
             (b.rawMaterialId ? rmByCode.get(String(b.rawMaterialId).toUpperCase()) : null) ||
             (b.rawMaterialName ? rmByName.get(String(b.rawMaterialName).trim().toLowerCase()) : null);

    if (!rm && b.rawMaterialId && typeof db.rawMaterial.findFirst === 'function') {
      rm = await db.rawMaterial.findFirst({
        where: { OR: [{ id: b.rawMaterialId }, { code: b.rawMaterialId }] },
        include: { category: true, uoms: true }
      });
    }

    const grn = b.grn;
    const lab = grn?.labTest;
    const grnItems = grn?.items || [];
    const po = b.po;

    // Find matching GRN item
    const matchingGrnItem = grnItems.find(gi =>
      (gi.batchNumber && b.batchNumber && gi.batchNumber.trim().toUpperCase() === b.batchNumber.trim().toUpperCase()) ||
      (rm && (gi.rmId === rm.id || gi.rmId === rm.code)) ||
      (b.rawMaterialName && gi.rmName && gi.rmName.trim().toLowerCase() === b.rawMaterialName.trim().toLowerCase())
    );

    // Find matching Lab Test result
    let matchingLabResult = null;
    if (lab && Array.isArray(lab.testResults)) {
      if (matchingGrnItem) {
        matchingLabResult = lab.testResults.find(tr => tr.grnItemId === matchingGrnItem.id);
      }
      if (!matchingLabResult && rm) {
        matchingLabResult = lab.testResults.find(tr => tr.rmId === rm.id || tr.rmId === rm.code);
      }
    }

    // Check PO items JSON for batch split metadata
    let matchingPoItem = null;
    let matchingPoBatch = null;
    if (po && Array.isArray(po.items)) {
      for (const it of po.items) {
        if (Array.isArray(it.batches)) {
          const foundB = it.batches.find(ib => ib.batchNumber && b.batchNumber && ib.batchNumber.trim().toUpperCase() === b.batchNumber.trim().toUpperCase());
          if (foundB) {
            matchingPoItem = it;
            matchingPoBatch = foundB;
            break;
          }
        }
        if (rm && (it.id === rm.id || it.rmId === rm.code || it.code === rm.code)) {
          matchingPoItem = it;
        }
      }
    }

    // Determine Lab Status & Expiry Date
    let effectiveExpiry = null;
    let expirySource = 'BATCH';
    let isLabRequired = false;
    let isLabExempt = false;

    if (matchingGrnItem) {
      isLabRequired = matchingGrnItem.labTestRequired !== false;
      isLabExempt = matchingGrnItem.labTestRequired === false;
    } else if (matchingPoItem) {
      isLabRequired = matchingPoItem.labTestRequired !== false;
      isLabExempt = matchingPoItem.labTestRequired === false;
    } else if (grn?.isExempt) {
      isLabExempt = true;
    }

    // Expiry priority: Lab result > Batch date > GRN item date > PO batch date > PO item date
    if (matchingLabResult && matchingLabResult.expiryDate) {
      effectiveExpiry = new Date(matchingLabResult.expiryDate);
      expirySource = 'LAB_TEST';
    } else if (b.expiryDate) {
      effectiveExpiry = new Date(b.expiryDate);
      expirySource = 'BATCH';
    } else if (matchingGrnItem?.expiryDate) {
      effectiveExpiry = new Date(matchingGrnItem.expiryDate);
      expirySource = 'GRN';
    } else if (matchingPoBatch?.expDate) {
      effectiveExpiry = parseDateSafe(matchingPoBatch.expDate);
      expirySource = 'PO_BATCH';
    } else if (matchingPoItem?.expiryDate || matchingPoItem?.expDate) {
      effectiveExpiry = parseDateSafe(matchingPoItem.expiryDate || matchingPoItem.expDate);
      expirySource = 'PO_ITEM';
    }

    // Resolve MFG Date
    let effectiveMfgDate = b.mfgDate ? new Date(b.mfgDate) : null;
    if (!effectiveMfgDate && matchingGrnItem?.mfgDate) {
      effectiveMfgDate = new Date(matchingGrnItem.mfgDate);
    } else if (!effectiveMfgDate && matchingPoBatch?.mfgDate) {
      effectiveMfgDate = parseDateSafe(matchingPoBatch.mfgDate);
    } else if (!effectiveMfgDate && matchingPoItem?.mfgDate) {
      effectiveMfgDate = parseDateSafe(matchingPoItem.mfgDate);
    }

    const effectiveWeight = b.weight || matchingGrnItem?.weight || matchingPoBatch?.weight || matchingPoItem?.weight || null;
    const effectiveMfgBatch = b.mfgBatchNo || matchingGrnItem?.mfgBatchNo || matchingPoBatch?.mfgBatchNo || matchingPoItem?.mfgBatchNo || po?.mfgBatchNo || null;

    // Calculate Days to Expiry and Status (daysRemaining === 0 counts as EXPIRING_SOON "Expires Today", strictly < 0 is EXPIRED)
    let daysRemaining = null;
    let healthStatus = 'NO_EXPIRY';
    let statusColor = 'slate';

    if (effectiveExpiry && !isNaN(effectiveExpiry.getTime())) {
      const expMidnight = new Date(effectiveExpiry.getFullYear(), effectiveExpiry.getMonth(), effectiveExpiry.getDate());
      daysRemaining = Math.round((expMidnight - todayMidnight) / (1000 * 60 * 60 * 24));

      if (daysRemaining < 0) {
        healthStatus = 'EXPIRED';
        statusColor = 'red';
      } else if (daysRemaining <= 30) {
        healthStatus = 'EXPIRING_SOON';
        statusColor = 'yellow';
      } else {
        healthStatus = 'SAFE';
        statusColor = 'green';
      }
    }

    // Quantities & Consumption Traceability
    const receivedQty = Number(b.receivedQty || 0);
    const sampleQty = Number(b.sampleQty || 0);
    const wastedQty = Number(b.wastedQty || 0);
    const usedQty = Math.max(0, Math.round((receivedQty - sampleQty - netQty - wastedQty) * 1000) / 1000);

    // Valuation & Loss Risk (RM master rate fallback -> PO line unitPrice -> PO average rate)
    const poAvgRate = po?.subtotal && po?.quantity && Number(po.quantity) > 0
      ? Number(po.subtotal) / Number(po.quantity)
      : 0;
    const rate = Number(rm?.ratePerUnit || matchingPoItem?.unitPrice || matchingPoItem?.rate || poAvgRate || 0);
    const batchValue = Math.round((netQty * rate) * 100) / 100;

    // Collect all sibling split batches from PO items for the "View" popup
    const allItemBatches = [];
    if (matchingPoItem && Array.isArray(matchingPoItem.batches)) {
      matchingPoItem.batches.forEach((sb, sIdx) => {
        allItemBatches.push({
          splitIndex: sIdx + 1,
          batchNumber: sb.batchNumber || `${b.batchNumber}-${String.fromCharCode(65 + sIdx)}`,
          quantity: Number(sb.quantity ?? sb.batchQuantity ?? 0),
          weight: sb.weight || effectiveWeight || '—',
          mfgBatchNo: sb.mfgBatchNo || effectiveMfgBatch || '—',
          mfgDate: sb.mfgDate || (effectiveMfgDate ? effectiveMfgDate.toISOString().slice(0, 10) : null),
          expDate: sb.expDate || (effectiveExpiry ? effectiveExpiry.toISOString().slice(0, 10) : null),
        });
      });
    }

    if (allItemBatches.length === 0 && grnItems.length > 1) {
      const matchingGrnSplits = grnItems.filter(gi =>
        (rm && (gi.rmId === rm.id || gi.rmId === rm.code)) ||
        (gi.rmName && gi.rmName.trim().toLowerCase() === (rm?.name || b.rawMaterialName || '').trim().toLowerCase())
      );
      if (matchingGrnSplits.length > 1) {
        matchingGrnSplits.forEach((gi, giIdx) => {
          allItemBatches.push({
            splitIndex: giIdx + 1,
            batchNumber: gi.batchNumber || `${b.batchNumber}-${String.fromCharCode(65 + giIdx)}`,
            quantity: Number(gi.actualReceivedQty || 0),
            weight: gi.weight || effectiveWeight || '—',
            mfgBatchNo: gi.mfgBatchNo || effectiveMfgBatch || '—',
            mfgDate: gi.mfgDate ? new Date(gi.mfgDate).toISOString().slice(0, 10) : null,
            expDate: gi.expiryDate ? new Date(gi.expiryDate).toISOString().slice(0, 10) : null,
          });
        });
      }
    }

    processedBatches.push({
      id: b.id,
      batchNumber: b.batchNumber,
      rawMaterialId: rm?.id || b.rawMaterialId,
      rawMaterialName: rm?.name || b.rawMaterialName,
      rawMaterialCode: rm?.code || 'RM-N/A',
      category: rm?.category?.name || b.rmCategory || 'General',
      uom: b.uom?.abbreviation || b.uom?.name || 'Units',
      totalRmStock: Number(rm?.currentStock || 0),
      receivedQty,
      sampleQty,
      usedQty,
      netQty,
      wastedQty,
      ratePerUnit: Math.round(rate * 100) / 100,
      batchValue,
      weight: effectiveWeight,
      mfgBatchNo: effectiveMfgBatch,
      mfgDate: effectiveMfgDate,
      expiryDate: effectiveExpiry,
      expirySource,
      isLabRequired,
      isLabExempt,
      labDecision: lab?.overallDecision || (isLabExempt ? 'EXEMPT' : (lab ? 'PENDING' : 'N/A')),
      daysRemaining,
      healthStatus,
      statusColor,
      storageLocation: b.storageLocation || 'Main RM Store',
      poId: po?.id || null,
      poReferenceNo: po?.referenceNo || 'N/A',
      poDate: po?.createdAt || null,
      grnId: grn?.id || null,
      grnReferenceNo: grn?.referenceNo || 'N/A',
      supplierName: po?.supplier?.name || 'N/A',
      receivedDate: grn?.receivedDate || b.createdAt,
      allSplitBatches: allItemBatches.length > 0 ? allItemBatches : [{
        splitIndex: 1,
        batchNumber: b.batchNumber,
        quantity: netQty,
        weight: effectiveWeight || '—',
        mfgBatchNo: effectiveMfgBatch || '—',
        mfgDate: effectiveMfgDate ? effectiveMfgDate.toISOString().slice(0, 10) : '—',
        expDate: effectiveExpiry ? effectiveExpiry.toISOString().slice(0, 10) : '—',
      }],
      status: b.status,
    });
  }

  // 4. Sort in Strict FEFO order: EXPIRED -> EXPIRING_SOON -> SAFE -> NO_EXPIRY
  processedBatches.sort((a, b) => {
    const orderMap = { EXPIRED: 1, EXPIRING_SOON: 2, SAFE: 3, NO_EXPIRY: 4 };
    const orderDiff = (orderMap[a.healthStatus] || 9) - (orderMap[b.healthStatus] || 9);
    if (orderDiff !== 0) return orderDiff;

    if (a.expiryDate && b.expiryDate) {
      return new Date(a.expiryDate) - new Date(b.expiryDate);
    }
    return 0;
  });

  // 5. Apply filters
  let filtered = processedBatches;
  if (search && search.trim()) {
    filtered = filterAndRankFuzzy(filtered, search, (item) => [
      item.rawMaterialName,
      item.rawMaterialCode,
      item.batchNumber,
      item.mfgBatchNo,
      item.category,
      item.poReferenceNo,
      item.grnReferenceNo,
      item.supplierName,
      item.storageLocation,
    ]);
  }

  if (category && category !== 'ALL') {
    filtered = filtered.filter(item => item.category.toLowerCase() === category.toLowerCase());
  }

  if (status && status !== 'ALL') {
    if (status === 'UPCOMING') {
      filtered = filtered.filter(item => item.healthStatus === 'EXPIRING_SOON' || item.healthStatus === 'SAFE');
    } else {
      filtered = filtered.filter(item => item.healthStatus === status);
    }
  }

  if (daysWindow && daysWindow !== 'ALL') {
    const days = parseInt(daysWindow, 10);
    if (!isNaN(days)) {
      filtered = filtered.filter(item => item.daysRemaining !== null && item.daysRemaining <= days);
    }
  }

  // 6. Compute KPI aggregates strictly from active remaining batches (netQty > 0)
  const expiredList = processedBatches.filter(b => b.healthStatus === 'EXPIRED');
  const soonList = processedBatches.filter(b => b.healthStatus === 'EXPIRING_SOON');
  const safeList = processedBatches.filter(b => b.healthStatus === 'SAFE');
  const noExpiryList = processedBatches.filter(b => b.healthStatus === 'NO_EXPIRY');

  const round2Qty = (n) => Math.round(n * 1000) / 1000;
  const round2Val = (n) => Math.round(n * 100) / 100;

  const totalExpiredQty = round2Qty(expiredList.reduce((s, b) => s + b.netQty, 0));
  const totalExpiredValue = round2Val(expiredList.reduce((s, b) => s + b.batchValue, 0));
  const totalExpiringSoonQty = round2Qty(soonList.reduce((s, b) => s + b.netQty, 0));
  const totalExpiringSoonValue = round2Val(soonList.reduce((s, b) => s + b.batchValue, 0));
  const totalSafeQty = round2Qty(safeList.reduce((s, b) => s + b.netQty, 0));
  const totalSafeValue = round2Val(safeList.reduce((s, b) => s + b.batchValue, 0));
  const totalUpcomingBatches = soonList.length + safeList.length;
  const totalUpcomingQty = round2Qty(totalExpiringSoonQty + totalSafeQty);
  const totalUpcomingValue = round2Val(totalExpiringSoonValue + totalSafeValue);
  const totalActiveValue = round2Val(processedBatches.reduce((s, b) => s + b.batchValue, 0));
  const totalLossAtRisk = round2Val(totalExpiredValue + totalExpiringSoonValue);

  const excludedDepletedCount = Math.max(dbExcludedDepletedCount, loopExcludedDepletedCount);

  return {
    summary: {
      totalBatches: processedBatches.length,
      excludedDepletedCount,
      totalExpiredBatches: expiredList.length,
      totalExpiredQty,
      totalExpiredValue,
      totalExpiringSoonBatches: soonList.length,
      totalExpiringSoonQty,
      totalExpiringSoonValue,
      totalSafeBatches: safeList.length,
      totalSafeQty,
      totalSafeValue,
      totalUpcomingBatches,
      totalUpcomingQty,
      totalUpcomingValue,
      totalNoExpiryBatches: noExpiryList.length,
      totalActiveValue,
      totalLossAtRisk,
    },
    batches: filtered,
  };
}

exports.computeFefoStockReport = computeFefoStockReport;

exports.getFefoStock = async (req, res, next) => {
  try {
    const result = await computeFefoStockReport(req.query || {}, prisma);
    res.json(result);
  } catch (error) {
    next(error);
  }
};

exports.getStock = async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const result = await computeRmStockCore({ period: 'all' });
    const stock = result.materials.map(m => ({
      id: m.id,
      code: m.code,
      name: m.name,
      category: m.category,
      categoryId: m.categoryId,
      createdAt: m.createdAt,
      currentStock: m.currentStock,
      stock: m.currentStock,
      availableQuantity: m.availableStock,
      availableStock: m.availableStock,
      inProgressStock: m.inProgressStock || 0,
      periodIn: m.periodInQty || 0,
      periodOut: m.periodOutQty || 0,
      floatingStock: 0,
      unit: m.uom,
      alertLevel: m.alertLevel,
      hasAlternateUom: Boolean(m.hasAlternateUom),
      alternateUom: m.alternateUom || null,
      conversionFactor: Number(m.conversionFactor || 1),
      consumptionUnit: m.consumptionUnit || null,
      baseUomQty: Number(m.baseUomQty || 1),
      alternateUomQty: Number(m.alternateUomQty || 1),

      // PO Derived Line Rate Per Quantity
      hasPo: m.hasPo,
      rateWithoutTax: m.rateWithoutTax,
      rateWithTax: m.rateWithTax,
      ratePerUnit: m.rateWithTax,
      baseRate: m.rateWithoutTax,
      gstPercentage: m.gstPercentage,
      gstApplicable: m.gstApplicable,

      // Stock Valuation (Total On-Hand Stock)
      valueWithoutTax: m.valueWithoutTax,
      valueWithTax: m.valueWithTax,
      value: m.valueWithTax,
      taxValue: m.taxValue,

      // Available Stock Valuation
      availableValueWithTax: m.currentStock > 0 ? Math.round((m.valueWithTax * (m.availableStock / m.currentStock)) * 100) / 100 : 0,
      availableValueWithoutTax: m.currentStock > 0 ? Math.round((m.valueWithoutTax * (m.availableStock / m.currentStock)) * 100) / 100 : 0,
      availableTaxValue: m.currentStock > 0 ? Math.round((m.taxValue * (m.availableStock / m.currentStock)) * 100) / 100 : 0,

      // In-Progress Floor WIP Valuation
      wipValueWithTax: m.currentStock > 0 ? Math.round((m.valueWithTax * (m.inProgressStock / m.currentStock)) * 100) / 100 : 0,
      wipValueWithoutTax: m.currentStock > 0 ? Math.round((m.valueWithoutTax * (m.inProgressStock / m.currentStock)) * 100) / 100 : 0,
      wipTaxValue: m.currentStock > 0 ? Math.round((m.taxValue * (m.inProgressStock / m.currentStock)) * 100) / 100 : 0,

      // PO Line Details
      poReferenceNo: m.poReferenceNo,
      poDate: m.poDate,
      poLineQty: m.poLineQty || null,
      poLineSubtotal: m.poLineSubtotal || null,
      poLineTotalWithTax: m.poLineTotalWithTax || null,

      // Master Standard Rate (reference only, not considered for stock valuation)
      masterStandardRate: m.masterStandardRate || 0
    }));

    res.json(stock);
  } catch (error) {
    next(error);
  }
};

exports.getMaterialHistory = async (req, res, next) => {
  try {
    const { id } = req.params;

    const rm = await prisma.rawMaterial.findFirst({
      where: {
        OR: [
          { id },
          { code: id }
        ]
      },
      include: {
        category: true,
        uoms: true
      }
    });

    if (!rm) {
      return res.status(404).json({ error: 'Raw material not found' });
    }

    // 1. Fetch Purchase Orders (matching direct rmId or code, name, or in items JSON)
    const directPOs = await prisma.rawMaterialPO.findMany({
      where: {
        status: { not: 'DELETED' },
        OR: [
          { rmId: rm.code },
          { rmId: rm.id },
          { name: { equals: rm.name, mode: 'insensitive' } }
        ]
      },
      include: {
        supplier: true,
        uom: true,
        user: { select: { id: true, name: true, email: true } },
        inventoryBatches: {
          include: { uom: true }
        },
        grnReceives: {
          include: {
            receiver: { select: { id: true, name: true } },
            labTest: {
              include: {
                tester: { select: { id: true, name: true } },
                testResults: true
              }
            },
            inventoryBatches: {
              include: {
                uom: true,
                adder: { select: { id: true, name: true } }
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const multiItemPOs = await prisma.rawMaterialPO.findMany({
      where: {
        status: { not: 'DELETED' },
        items: { not: null },
        id: { notIn: directPOs.map(p => p.id) }
      },
      include: {
        supplier: true,
        uom: true,
        user: { select: { id: true, name: true, email: true } },
        inventoryBatches: {
          include: { uom: true }
        },
        grnReceives: {
          include: {
            receiver: { select: { id: true, name: true } },
            labTest: {
              include: {
                tester: { select: { id: true, name: true } },
                testResults: true
              }
            },
            inventoryBatches: {
              include: {
                uom: true,
                adder: { select: { id: true, name: true } }
              }
            }
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });

    const matchedMultiItemPOs = multiItemPOs.filter(po => {
      if (Array.isArray(po.items)) {
        return po.items.some(item => {
          if (item.id === rm.id || item.rmId === rm.code || item.id === rm.code) {
            return true;
          }
          if (!item.id && !item.rmId && item.name && item.name.trim().toLowerCase() === rm.name.trim().toLowerCase()) {
            const itemCat = (item.category || item.categoryName || '').trim().toLowerCase();
            const rmCat = (rm.category?.name || '').trim().toLowerCase();
            return !itemCat || !rmCat || itemCat === rmCat;
          }
          return false;
        });
      }
      return false;
    });

    const allMatchedPOs = [...directPOs, ...matchedMultiItemPOs].sort(
      (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    );

    const formattedPurchases = allMatchedPOs.map(po => {
      let specificItem = null;
      if (Array.isArray(po.items)) {
        specificItem = po.items.find(item => {
          if (item.id === rm.id || item.rmId === rm.code || item.id === rm.code) {
            return true;
          }
          if (!item.id && !item.rmId && item.name && item.name.trim().toLowerCase() === rm.name.trim().toLowerCase()) {
            const itemCat = (item.category || item.categoryName || '').trim().toLowerCase();
            const rmCat = (rm.category?.name || '').trim().toLowerCase();
            return !itemCat || !rmCat || itemCat === rmCat;
          }
          return false;
        });
      }

      const orderedQty = specificItem ? Number(specificItem.quantity || 0) : Number(po.quantity || 0);
      const unitPrice = specificItem ? Number(specificItem.unitPrice || 0) : (Number(po.quantity) > 0 ? Number(po.amount) / Number(po.quantity) : Number(po.amount || 0));
      const gstPercentage = specificItem && specificItem.gstApplicable !== false ? Number(specificItem.gstPercentage || 0) : 0;
      const unitPriceWithGst = Math.round((unitPrice * (1 + gstPercentage / 100)) * 100) / 100;
      const itemTotal = specificItem ? (Number(specificItem.total) || (orderedQty * unitPriceWithGst)) : Number(po.grandTotal || po.amount || 0);

      // Collect all batch numbers for this PO (inventory batches + grn batches)
      const b1 = Array.isArray(po.inventoryBatches) ? po.inventoryBatches.map(b => b.batchNumber) : [];
      const b2 = Array.isArray(po.grnReceives) ? po.grnReceives.flatMap(g => Array.isArray(g.inventoryBatches) ? g.inventoryBatches.map(b => b.batchNumber) : []) : [];
      const allPoBatches = Array.from(new Set([...b1, ...b2])).filter(Boolean);

      // Check GRN for supplier invoice details if PO does not have them directly
      const grnWithInv = Array.isArray(po.grnReceives) ? po.grnReceives.find(g => g.invoiceDate || g.invoiceNumber) : null;
      const supplierInvoiceDate = po.supplierInvoiceDate || grnWithInv?.invoiceDate || null;
      const supplierInvoiceNo = po.supplierInvoiceNo || grnWithInv?.invoiceNumber || null;

      return {
        id: po.id,
        referenceNo: po.referenceNo || 'N/A',
        orderDate: po.createdAt,
        supplierInvoiceDate,
        supplierInvoiceNo,
        invoiceDate: supplierInvoiceDate,
        expectedDelivery: po.expectedDelivery,
        supplierId: po.supplierId,
        supplierName: po.supplier ? po.supplier.name : 'Unknown Supplier',
        supplierContact: po.supplier ? (po.supplier.phone || po.supplier.email) : null,
        status: po.status,
        paymentStatus: po.paymentStatus || 'UNPAID',
        paidAmount: Number(po.paidAmount || 0),
        grandTotal: Number(po.grandTotal || po.amount || 0),
        orderedQty,
        unitPrice,
        unitPriceWithGst,
        gstPercentage,
        itemTotal,
        uom: specificItem?.uomLabel || (po.uom ? (po.uom.abbreviation || po.uom.name) : rm.unitId),
        createdBy: po.user ? po.user.name : null,
        grnCount: po.grnReceives?.length || 0,
        batches: allPoBatches,
        batchNumbersStr: allPoBatches.join(', ')
      };
    });

    // 2. Fetch GRN Receipts
    const grnItems = await prisma.gRNReceiveItem.findMany({
      where: {
        OR: [
          { rmId: rm.id },
          { rmId: rm.code }
        ]
      },
      include: {
        grn: {
          include: {
            po: {
              include: {
                supplier: true
              }
            },
            receiver: { select: { id: true, name: true, email: true } },
            labTest: {
              include: {
                tester: { select: { id: true, name: true } },
                testResults: true
              }
            },
            inventoryBatches: {
              include: {
                uom: true,
                adder: { select: { id: true, name: true } }
              }
            }
          }
        },
        labResults: true
      },
      orderBy: { createdAt: 'desc' }
    });

    const formattedGRN = grnItems.map(item => {
      const grn = item.grn;
      const lab = grn?.labTest;
      const batch = grn?.inventoryBatches?.[0];
      return {
        id: item.id,
        grnId: grn?.id,
        referenceNo: grn?.referenceNo || 'N/A',
        receivedDate: grn?.receivedDate || item.createdAt,
        poId: grn?.poId,
        poReferenceNo: grn?.po?.referenceNo || 'N/A',
        supplierName: grn?.po?.supplier?.name || 'N/A',
        expectedQty: Number(item.expectedQty || 0),
        actualReceivedQty: Number(item.actualReceivedQty || 0),
        returnQty: Number(item.returnQty || 0),
        discrepancyNotes: grn?.discrepancyNotes,
        vehicleNumber: grn?.vehicleNumber,
        driverName: grn?.driverName,
        challanNumber: grn?.challanNumber,
        invoiceNumber: grn?.invoiceNumber,
        invoiceDate: grn?.invoiceDate,
        isShortDelivery: grn?.isShortDelivery || false,
        inventoryStatus: grn?.inventoryStatus || 'NOT_UPLOADED',
        grnStatus: grn?.status || 'PENDING_LAB',
        receivedByName: grn?.receiver?.name || 'Gate Officer',
        batch: batch ? {
          id: batch.id,
          batchNumber: batch.batchNumber,
          netQty: Number(batch.netQty || 0),
          sampleQty: Number(batch.sampleQty || 0),
          storageLocation: batch.storageLocation || 'Main Warehouse',
          expiryDate: batch.expiryDate,
          status: batch.status,
          addedByName: batch.adder?.name || 'Inventory Officer',
          createdAt: batch.createdAt
        } : null,
        labTest: lab ? {
          id: lab.id,
          overallDecision: lab.overallDecision || 'PENDING',
          status: lab.status,
          testedByName: lab.tester?.name || 'Lab Staff',
          testedAt: lab.createdAt,
          sampleQty: Number(lab.sampleQty || 0),
          labNotes: lab.labNotes,
          overrideReason: lab.overrideReason
        } : null
      };
    });

    // 3. Fetch Inventory Batches
    const batches = await prisma.inventoryBatch.findMany({
      where: {
        OR: [
          { rawMaterialId: rm.id },
          ...(rm.code ? [{ rawMaterialId: rm.code }] : []),
          {
            rawMaterialName: { equals: rm.name, mode: 'insensitive' },
            rmCategory: { equals: rm.category?.name, mode: 'insensitive' }
          }
        ]
      },
      include: {
        po: { include: { supplier: true } },
        grn: { include: { receiver: { select: { name: true } } } },
        uom: true,
        adder: { select: { name: true, email: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const formattedBatches = batches.map(b => ({
      id: b.id,
      batchNumber: b.batchNumber,
      poId: b.poId || b.po?.id,
      grnId: b.grnId || b.grn?.id,
      poReferenceNo: b.po?.referenceNo || 'N/A',
      grnReferenceNo: b.grn?.referenceNo || 'N/A',
      supplierName: b.po?.supplier?.name || 'N/A',
      receivedQty: Number(b.receivedQty || 0),
      sampleQty: Number(b.sampleQty || 0),
      netQty: Number(b.netQty || 0),
      uom: b.uom ? (b.uom.abbreviation || b.uom.name) : rm.unitId,
      storageLocation: b.storageLocation || 'Main RM Warehouse',
      expiryDate: b.expiryDate,
      status: b.status,
      addedByName: b.adder?.name || 'Inventory Team',
      createdAt: b.createdAt
    }));

    // 4. Fetch QC & Lab Test Reports
    const labResults = await prisma.gRNLabTestResult.findMany({
      where: {
        OR: [
          { rmId: rm.id },
          { rmId: rm.code }
        ]
      },
      include: {
        labTest: {
          include: {
            tester: { select: { name: true, email: true } },
            grn: {
              include: {
                po: { include: { supplier: true } }
              }
            }
          }
        },
        grnItem: true
      },
      orderBy: { createdAt: 'desc' }
    });

    const formattedLabReports = labResults.map(lr => {
      const lt = lr.labTest;
      return {
        id: lr.id,
        labTestId: lt?.id,
        grnId: lt?.grn?.id,
        poId: lt?.grn?.poId,
        grnReferenceNo: lt?.grn?.referenceNo || 'N/A',
        poReferenceNo: lt?.grn?.po?.referenceNo || 'N/A',
        supplierName: lt?.grn?.po?.supplier?.name || 'N/A',
        testDate: lt?.createdAt || lr.createdAt,
        passed: lr.passed,
        overallDecision: lt?.overallDecision || (lr.passed ? 'APPROVED' : 'REJECTED'),
        status: lt?.status || 'COMPLETED',
        testedByName: lt?.tester?.name || 'Lab Assistant',
        sampleQty: Number(lt?.sampleQty || 0),
        expiryDate: lr.expiryDate,
        testNotes: lr.testNotes || lt?.labNotes || null,
        overrideReason: lt?.overrideReason || null,
        categoryParams: lr.categoryParams || lt?.categoryParams || null
      };
    });

    // 5. Fetch Stock Adjustments
    const adjustments = await prisma.rMStockAdjustment.findMany({
      where: { rawMaterialId: rm.id },
      include: {
        user: { select: { name: true, email: true, role: true } }
      },
      orderBy: { createdAt: 'desc' }
    });

    const formattedAdjustments = adjustments
      .filter(a => {
        const notesLower = String(a.notes || '').toLowerCase();
        return !notesLower.includes('sold / dispatched in') && !notesLower.includes('sold/dispatched in');
      })
      .map(a => ({
        id: a.id,
        type: a.type,
        quantity: Number(a.quantity || 0),
        notes: a.notes || 'No reason provided',
        createdAt: a.createdAt,
        updatedAt: a.updatedAt || a.createdAt,
        userName: a.user?.name || 'Supervisor',
        userRole: a.user?.role || 'SUPERVISOR'
      }));

    // 6. Fetch RM Wastage
    const wasteItems = await prisma.rMWasteItem.findMany({
      where: { rawMaterialId: rm.id },
      include: {
        waste: {
          include: {
            responsibleUser: { select: { name: true, role: true } },
            creatorUser: { select: { name: true, role: true } }
          }
        },
        uom: true
      },
      orderBy: { createdAt: 'desc' }
    });

    const formattedWaste = wasteItems.map(wi => {
      const isProdFailed = Boolean(
        (wi.remarks && (wi.remarks.includes('Production Failed') || wi.remarks.includes('Production Cancelled'))) ||
        (wi.waste?.note && (wi.waste.note.includes('Production Failed') || wi.waste.note.includes('Production Cancelled')))
      );
      return {
        id: wi.id,
        wasteId: wi.wasteId,
        referenceNo: wi.waste?.referenceNo || 'N/A',
        date: wi.waste?.date || wi.createdAt,
        quantity: Number(wi.quantity || 0),
        uom: wi.uom ? (wi.uom.abbreviation || wi.uom.name) : rm.unitId,
        lossAmount: Number(wi.lossAmount || 0),
        batchId: wi.batchId || null,
        batchNumber: wi.batchNumber || null,
        mfgBatchNo: wi.mfgBatchNo || null,
        mfgDate: wi.mfgDate || null,
        expiryDate: wi.expiryDate || null,
        weight: wi.weight || null,
        remarks: wi.remarks || null,
        notes: wi.remarks || wi.waste?.note || 'No reason specified',
        isProductionFailed: isProdFailed,
        responsiblePerson: wi.waste?.responsibleUser?.name || 'N/A',
        createdBy: wi.waste?.creatorUser?.name || 'Staff',
        createdAt: wi.createdAt
      };
    });

    // 7. Fetch Production Usages
    const usages = await prisma.productionBatchRMUsage.findMany({
      where: {
        OR: [
          { rmId: rm.id },
          ...(rm.code ? [{ rmId: rm.code }] : [])
        ]
      },
      include: {
        batch: {
          include: {
            product: true
          }
        }
      },
      orderBy: { batch: { createdAt: 'desc' } }
    });

    // Deduplicate usages by batchId to ensure exact 1-to-1 sync with production batches
    const uniqueUsagesMap = new Map();
    for (const u of usages) {
      if (u.batch?.deletedAt) continue;
      const bKey = String(u.batchId || u.batch?.id || u.batch?.batchNo || u.id);
      if (!uniqueUsagesMap.has(bKey)) {
        uniqueUsagesMap.set(bKey, u);
      } else {
        const existing = uniqueUsagesMap.get(bKey);
        const isBetter = String(u.status || '').toUpperCase() === 'CONSUMED' || String(u.batch?.status || '').toLowerCase() === 'completed';
        if (isBetter && String(existing.status || '').toUpperCase() !== 'CONSUMED') {
          uniqueUsagesMap.set(bKey, u);
        }
      }
    }
    const deduplicatedUsages = Array.from(uniqueUsagesMap.values());

    const latestPoObj = formattedPurchases[0];
    const latestPoRate = latestPoObj 
      ? Number(latestPoObj.unitPriceWithGst || latestPoObj.unitPrice || 0) 
      : Number(rm.ratePerUnit || 0);

    const formattedUsages = deduplicatedUsages.map(u => {
      const batchNoStr = u.batch?.batchNo || u.batch?.referenceNo || 'N/A';
      const prodNameStr = u.batch?.product?.name 
        ? `${u.batch.product.name}${u.batch.product.code ? ` (${u.batch.product.code})` : ''}` 
        : 'Finished Product';
      const rawBatchStatus = u.batch?.status || 'COMPLETED';
      const isCancelled = String(rawBatchStatus).toLowerCase() === 'cancelled' || 
        String(u.status || '').toLowerCase() === 'cancelled' ||
        Boolean(u.batch?.cancelledAt);
      const batchStatus = isCancelled ? 'Cancelled' : rawBatchStatus;

      const reqQty = Number(u.requiredQty || 0);
      const actQty = Number(u.actualUsedQty || 0);
      const factor = getConversionFactor(rm.unitId, u.selectedUom || rm.alternateUom, u.conversionFactorUsed, rm);
      const isAlt = Boolean(u.selectedUom && rm.alternateUom && u.selectedUom.toLowerCase() === rm.alternateUom.toLowerCase());

      // Deterministic Canonical Base Quantity calculation (supports small alternate UOMs like 15 gm as well as >= 50)
      const canonicalReqQty = resolveUsageQtyToBase(reqQty, u, rm);
      const canonicalActQty = resolveUsageQtyToBase(actQty, u, rm, canonicalReqQty);

      // Unit Cost normalization (ensure ₹/BaseUOM, e.g. ₹48/L instead of ₹0.048/ml):
      let effectiveUnitCost = Number(u.unitCost || 0);
      if (factor > 1 && effectiveUnitCost > 0 && effectiveUnitCost < 1 && (isAlt || Number(rm.ratePerUnit || 0) >= 10)) {
        effectiveUnitCost = Number((effectiveUnitCost * factor).toFixed(2));
      }

      const altActQty = factor > 1 ? Number((canonicalActQty * factor).toFixed(2)) : null;
      const altReqQty = factor > 1 ? Number((canonicalReqQty * factor).toFixed(2)) : null;

      const effectivePoRate = effectiveUnitCost > 0 ? effectiveUnitCost : (latestPoRate > 0 ? latestPoRate : Number(rm.ratePerUnit || 0));
      const calculatedPrice = Number((canonicalActQty * effectivePoRate).toFixed(2));
      const batchNoTakenFrom = u.internalBatchNo || u.supplierBatchNo || (formattedBatches.length > 0 ? formattedBatches[0].batchNumber : null) || 'Primary RM Batch';

      return {
        id: u.id,
        batchId: u.batchId,
        batchNumber: batchNoStr,
        batchReferenceNo: u.batch?.referenceNo || 'N/A',
        batchNo: u.batch?.batchNo || null,
        productName: prodNameStr,
        productOnlyName: u.batch?.product?.name || 'Finished Product',
        productCode: u.batch?.product?.code || '',
        batchStatus,
        isCancelled,
        requiredQty: canonicalReqQty,
        altRequiredQty: altReqQty,
        availableQtyAtTime: Number(u.availableQtyAtTime || 0),
        actualUsedQty: canonicalActQty,
        altActualUsedQty: altActQty,
        selectedUom: u.selectedUom || (isAlt ? rm.alternateUom : rm.unitId),
        inputQty: u.inputQty || (isAlt ? actQty : canonicalActQty),
        effectiveUsedQty: isCancelled ? 0 : canonicalActQty,
        unitCost: effectivePoRate,
        totalCost: calculatedPrice,
        effectiveTotalCost: isCancelled ? 0 : calculatedPrice,
        poRate: effectivePoRate,
        calculatedPrice,
        batchNoTakenFrom,
        internalBatchNo: u.internalBatchNo || null,
        supplierBatchNo: u.supplierBatchNo || null,
        usageStatus: isCancelled ? 'CANCELLED' : u.status,
        date: u.batch?.startDate || u.batch?.createdAt || new Date()
      };
    });

    // 7b. Also include active In-Progress per-product WIP allocations from production_batch_allocation
    // when not already tracked in productionBatchRMUsage so RMHistoryDrawer reflects live WIP lots accurately.
    const activeWipAllocs = await prisma.$queryRawUnsafe(`
      SELECT
        pa.id, pa.batch_id, pa.product_id, pa.product_rms,
        pb.batch_no, pb.reference_no, pb.status AS batch_status,
        pb.start_date, pb.started_at, pb.created_at,
        fp.name AS product_name, fp.code AS product_code
      FROM production_batch_allocation pa
      JOIN production_batches pb ON pb.id = pa.batch_id
      LEFT JOIN products fp ON fp.id = COALESCE(pa.product_id, pb.product_id)
      WHERE pb.deleted_at IS NULL
        AND pb.cancelled_at IS NULL
        AND pb.completed_at IS NULL
        AND pb.complete_date IS NULL
        AND LOWER(COALESCE(pb.status, '')) NOT IN ('draft', 'planned', 'scheduled', 'pending', 'cancelled', 'completed')
    `).catch(() => []);

    const rmIdLower = String(rm.id).toLowerCase();
    const rmCodeUpper = String(rm.code || '').trim().toUpperCase();
    const historyFactor = getConversionFactor(rm.unitId, rm.alternateUom, rm.conversionFactor, rm);

    for (const pa of (activeWipAllocs || [])) {
      if (uniqueUsagesMap.has(String(pa.batch_id))) continue;
      let prmList = [];
      if (Array.isArray(pa.product_rms)) prmList = pa.product_rms;
      else if (typeof pa.product_rms === 'string') {
        try { prmList = JSON.parse(pa.product_rms || '[]'); } catch (_) { prmList = []; }
      }
      if (!Array.isArray(prmList)) continue;

      for (let idx = 0; idx < prmList.length; idx++) {
        const prm = prmList[idx];
        const candId = String(prm?.rmId || prm?.rawMaterialId || '').toLowerCase();
        const candCode = String(prm?.rmCode || prm?.rawMaterialCode || '').trim().toUpperCase();
        const matchesRm = candId === rmIdLower || (rmCodeUpper && candCode === rmCodeUpper);
        if (!matchesRm) continue;

        const baseQty = resolveProductRmBaseQty(prm, rm);
        if (baseQty <= 0) continue;

        const lotObj = Array.isArray(prm.allocatedBatches) ? prm.allocatedBatches[0] : null;
        const lotNo = lotObj?.internalBatchNo || lotObj?.lotNumber || prm.lotBatchNo || 'Floor Allocation';
        const effectiveRate = latestPoRate > 0 ? latestPoRate : Number(rm.ratePerUnit || 0);
        const calcCost = Number((baseQty * effectiveRate).toFixed(2));
        const altQty = historyFactor > 1 ? Number((baseQty * historyFactor).toFixed(2)) : null;

        formattedUsages.push({
          id: `wip-${pa.id}-${idx}`,
          batchId: pa.batch_id,
          batchNumber: pa.batch_no || pa.reference_no || 'N/A',
          batchReferenceNo: pa.reference_no || 'N/A',
          batchNo: pa.batch_no || null,
          productName: pa.product_name ? `${pa.product_name}${pa.product_code ? ` (${pa.product_code})` : ''}` : 'Finished Product',
          productOnlyName: pa.product_name || 'Finished Product',
          productCode: pa.product_code || '',
          batchStatus: pa.batch_status || 'In Progress',
          isCancelled: false,
          isWipAllocation: true,
          requiredQty: baseQty,
          altRequiredQty: altQty,
          availableQtyAtTime: Number(rm.currentStock || 0),
          actualUsedQty: baseQty,
          altActualUsedQty: altQty,
          selectedUom: prm.uom || rm.unitId,
          inputQty: Number(prm.takenQty ?? prm.qty ?? baseQty),
          effectiveUsedQty: baseQty,
          unitCost: effectiveRate,
          totalCost: calcCost,
          effectiveTotalCost: calcCost,
          poRate: effectiveRate,
          calculatedPrice: calcCost,
          batchNoTakenFrom: lotNo,
          internalBatchNo: lotObj?.internalBatchNo || null,
          supplierBatchNo: lotObj?.supplierBatchNo || null,
          usageStatus: 'IN_PROGRESS',
          date: pa.start_date || pa.started_at || pa.created_at || new Date()
        });
      }
    }

    // 8. Fetch Purchase Returns
    const poIds = formattedPurchases.map(p => p.id);
    const grnIds = formattedGRN.map(g => g.grnId).filter(Boolean);

    const returns = (poIds.length > 0 || grnIds.length > 0) ? await prisma.purchaseReturn.findMany({
      where: {
        OR: [
          { poId: { in: poIds } },
          { grnId: { in: grnIds } }
        ]
      },
      include: {
        po: { include: { supplier: true } },
        grn: true,
        creator: { select: { name: true } },
        responsibleUser: { select: { name: true } }
      },
      orderBy: { returnDate: 'desc' }
    }) : [];

    const formattedReturns = returns.map(r => ({
      id: r.id,
      referenceNo: r.referenceNo,
      returnDate: r.returnDate,
      returnQty: Number(r.returnQty || 0),
      returnReason: r.returnReason,
      reasonDescription: r.reasonDescription,
      poId: r.poId,
      grnId: r.grnId,
      supplierName: r.po?.supplier?.name || 'N/A',
      poReferenceNo: r.po?.referenceNo || 'N/A',
      grnReferenceNo: r.grn?.referenceNo || 'N/A',
      status: r.status,
      initiatedBy: r.initiatedBy,
      createdByName: r.creator?.name || 'Staff'
    }));

    // 8.b Fetch Resale & Sales Dispatches (Only Invoices/POS, never quotations or unconverted sales orders)
    const resaleItems = await prisma.customerOrderItem.findMany({
      where: {
        rawMaterialId: rm.id,
        order: {
          deletedAt: null,
          type: { in: ['Invoice', 'Tax Invoice', 'POS', 'INVOICE', 'TAX_INVOICE', 'Tax_Invoice', 'pos'] },
          status: { notIn: ['Cancelled', 'Draft'] }
        }
      },
      include: {
        order: {
          include: {
            customer: true
          }
        }
      },
      orderBy: { order: { createdAt: 'desc' } }
    });

    const formattedResales = resaleItems.map(item => {
      const order = item.order;
      const customerName = order?.customer?.name || order?.customerName || 'Direct Customer';
      const docType = order?.type || 'Invoice';
      const docNo = order?.docNo || order?.referenceNo || 'N/A';
      const referenceNo = order?.referenceNo || 'N/A';
      const primaryBatchNo = item.batchNo || (item.batchAllocationsData && Array.isArray(item.batchAllocationsData) && item.batchAllocationsData[0]?.batchNo) || 'Direct Warehouse Stock';

      return {
        id: item.id,
        orderId: item.orderId,
        docType,
        docNo,
        referenceNo,
        orderDate: order?.createdAt || item.deliveryDate,
        deliveryDate: item.deliveryDate || order?.deliveryDate,
        customerName,
        customerId: order?.customerId,
        customerPhone: order?.customerPhone || order?.customer?.phone || null,
        quantity: Number(item.quantity || 0),
        uom: item.uomName || rm.unitId,
        unitPrice: Number(item.unitPrice || 0),
        discount: Number(item.discount || 0),
        subtotal: Number(item.subtotal || 0),
        isPackingCharge: Boolean(item.isPackingCharge),
        batchNo: primaryBatchNo,
        batchAllocations: item.batchAllocationsData || null,
        status: order?.status || 'Confirmed',
        orderMode: order?.orderMode || 'STANDARD'
      };
    });

    const deliveredResales = formattedResales.filter(r => 
      ['Delivered', 'Invoiced', 'Completed', 'Paid'].includes(r.status) || 
      ['invoice', 'tax invoice', 'pos', 'tax_invoice'].includes(String(r.docType || '').trim().toLowerCase())
    );
    const totalResaleQty = Number(deliveredResales.reduce((acc, r) => acc + r.quantity, 0).toFixed(4));
    const totalResaleAmount = Number(deliveredResales.reduce((acc, r) => acc + r.subtotal, 0).toFixed(2));

    // 9. Calculate Aggregate Metrics
    const currentStock = Number(rm.currentStock || 0);
    const latestPurchase = formattedPurchases[0];
    const ratePerUnit = latestPurchase ? Number(latestPurchase.unitPriceWithGst || latestPurchase.unitPrice) : Number(rm.ratePerUnit || 0);
    const alertLevel = Number(rm.alertLevel || 0);

    const totalPurchasedQty = formattedPurchases.reduce((acc, p) => acc + p.orderedQty, 0);
    const totalPurchasedValue = formattedPurchases.reduce((acc, p) => acc + (p.itemTotal || 0), 0);
    const totalInwardedQty = formattedGRN.reduce((acc, g) => acc + g.actualReceivedQty, 0);
    
    // Only completed (non-cancelled) production batches count towards consumed metrics
    // In-progress or planned batches have not been deducted from warehouse stock yet.
    const completedUsages = formattedUsages.filter(u => 
      !u.isCancelled && 
      ['completed', 'qc_exempt', 'closed', 'yield completed', 'yielded'].includes(String(u.batchStatus || '').toLowerCase())
    );
    const inProgressUsages = formattedUsages.filter(u =>
      !u.isCancelled &&
      ['in progress', 'planned', 'running'].includes(String(u.batchStatus || '').toLowerCase())
    );
    const cancelledUsages = formattedUsages.filter(u => u.isCancelled);

    const totalConsumedQty = Number(completedUsages.reduce((acc, u) => acc + u.effectiveUsedQty, 0).toFixed(4));
    const totalConsumedCost = Number(completedUsages.reduce((acc, u) => acc + u.effectiveTotalCost, 0).toFixed(2));
    const totalAllocatedQty = Number(inProgressUsages.reduce((acc, u) => acc + u.requiredQty, 0).toFixed(4));

    const totalAdjustmentAddition = formattedAdjustments
      .filter(a => a.type === 'ADDITION')
      .reduce((acc, a) => acc + a.quantity, 0);
    const totalAdjustmentSubtraction = formattedAdjustments
      .filter(a => a.type === 'SUBTRACTION')
      .reduce((acc, a) => acc + a.quantity, 0);
    const netAdjustedQty = totalAdjustmentAddition - totalAdjustmentSubtraction;

    const totalWastedQty = formattedWaste.reduce((acc, w) => acc + w.quantity, 0);
    const totalWastedLoss = formattedWaste.reduce((acc, w) => acc + w.lossAmount, 0);

    const stockHealth = currentStock <= 0 ? 'CRITICAL' : (currentStock <= alertLevel ? 'LOW' : 'OPTIMAL');

    const hasHistory = (
      formattedPurchases.length > 0 ||
      formattedGRN.length > 0 ||
      formattedBatches.length > 0 ||
      formattedLabReports.length > 0 ||
      formattedAdjustments.length > 0 ||
      formattedWaste.length > 0 ||
      formattedUsages.length > 0 ||
      formattedReturns.length > 0 ||
      formattedResales.length > 0
    );

    // 10. Generate Unified Chronological Timeline
    const timelineEvents = [];

    deliveredResales.forEach(r => {
      timelineEvents.push({
        id: `resale-${r.id}`,
        type: 'RESALE_OUTFLOW',
        title: `${r.docType}: ${r.quantity} ${r.uom} ${r.isPackingCharge ? '(Packing Item)' : 'Sold/Dispatched'}`,
        subtitle: `Doc: ${r.docNo} • Customer: ${r.customerName} • Batch: ${r.batchNo}`,
        timestamp: r.orderDate,
        status: r.status,
        badgeColor: 'purple',
        user: 'Sales Team',
        metadata: {
          orderId: r.orderId,
          docNo: r.docNo,
          referenceNo: r.referenceNo,
          docType: r.docType,
          quantity: r.quantity,
          subtotal: r.subtotal,
          customerName: r.customerName,
          isPackingCharge: r.isPackingCharge
        }
      });
    });

    formattedPurchases.forEach(p => {
      const invDateStr = p.supplierInvoiceDate ? new Date(p.supplierInvoiceDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : null;
      timelineEvents.push({
        id: `po-${p.id}`,
        type: 'PURCHASE_ORDER',
        title: `PO Created: ${p.referenceNo}`,
        subtitle: `Supplier: ${p.supplierName} • Qty: ${p.orderedQty} ${p.uom}${invDateStr ? ` • Supplier Inv Date: ${invDateStr}` : ''}`,
        timestamp: p.orderDate,
        status: p.status,
        badgeColor: 'blue',
        user: p.createdBy,
        metadata: {
          poId: p.id,
          referenceNo: p.referenceNo,
          orderedQty: p.orderedQty,
          rate: p.unitPrice,
          total: p.itemTotal,
          paymentStatus: p.paymentStatus,
          supplierInvoiceDate: p.supplierInvoiceDate,
          supplierInvoiceNo: p.supplierInvoiceNo
        }
      });
    });

    formattedGRN.forEach(g => {
      timelineEvents.push({
        id: `grn-${g.id}`,
        type: 'GRN_RECEIVE',
        title: `GRN Received: ${g.referenceNo}`,
        subtitle: `Received: ${g.actualReceivedQty} ${rm.unitId} • PO: ${g.poReferenceNo}`,
        timestamp: g.receivedDate,
        status: g.grnStatus,
        badgeColor: 'teal',
        user: g.receivedByName,
        metadata: {
          grnId: g.grnId || g.id,
          poId: g.poId,
          referenceNo: g.referenceNo,
          poReferenceNo: g.poReferenceNo,
          challan: g.challanNumber,
          vehicle: g.vehicleNumber,
          supplier: g.supplierName
        }
      });
    });

    formattedBatches.forEach(b => {
      timelineEvents.push({
        id: `batch-${b.id}`,
        type: 'INVENTORY_BATCH',
        title: `Batch Stored: ${b.batchNumber}`,
        subtitle: `Net Qty: ${b.netQty} ${b.uom} • Location: ${b.storageLocation}`,
        timestamp: b.createdAt,
        status: b.status,
        badgeColor: 'emerald',
        user: b.addedByName,
        metadata: {
          batchId: b.id,
          batchNumber: b.batchNumber,
          grnId: b.grnId,
          storageLocation: b.storageLocation,
          expiryDate: b.expiryDate
        }
      });
    });

    formattedLabReports.forEach(l => {
      timelineEvents.push({
        id: `lab-${l.id}`,
        type: 'LAB_QC',
        title: `QC Inspection: ${l.overallDecision}`,
        subtitle: `GRN: ${l.grnReferenceNo} • Tested by: ${l.testedByName}`,
        timestamp: l.testDate,
        status: l.overallDecision,
        badgeColor: l.overallDecision === 'APPROVED' ? 'emerald' : (l.overallDecision === 'REJECTED' ? 'rose' : 'amber'),
        user: l.testedByName,
        metadata: {
          labTestId: l.labTestId,
          grnId: l.grnId,
          grnReferenceNo: l.grnReferenceNo,
          notes: l.testNotes,
          sampleQty: l.sampleQty
        }
      });
    });

    formattedAdjustments.forEach(a => {
      const isAdd = a.type === 'ADDITION';
      timelineEvents.push({
        id: `adj-${a.id}`,
        type: 'STOCK_ADJUSTMENT',
        title: `Stock ${isAdd ? 'Addition (+)' : 'Subtraction (-)'}: ${a.quantity} ${rm.unitId}`,
        subtitle: `Reason: ${a.notes}`,
        timestamp: a.createdAt,
        status: a.type,
        badgeColor: isAdd ? 'cyan' : 'amber',
        user: `${a.userName} (${a.userRole})`,
        metadata: {
          notes: a.notes
        }
      });
    });

    formattedWaste.forEach(w => {
      const isProdFailed = Boolean(
        w.isProductionFailed ||
        (w.remarks && (w.remarks.includes('Production Failed') || w.remarks.includes('Production Cancelled'))) ||
        (w.notes && (w.notes.includes('Production Failed') || w.notes.includes('Production Cancelled')))
      );
      timelineEvents.push({
        id: `waste-${w.id}`,
        type: 'RM_WASTE',
        title: isProdFailed ? `RM Wastage: Production Failed (${w.quantity} ${w.uom})` : `Wastage Recorded: ${w.quantity} ${w.uom}`,
        subtitle: `Loss: ₹${Number(w.lossAmount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} • Ref: ${w.referenceNo}${w.batchNumber ? ` • Lot: ${w.batchNumber}` : ''}${w.remarks ? ` • ${w.remarks}` : ''}`,
        timestamp: w.date,
        status: isProdFailed ? 'PRODUCTION_FAILED' : 'WASTED',
        badgeColor: 'rose',
        user: w.responsiblePerson,
        metadata: {
          wasteId: w.wasteId,
          referenceNo: w.referenceNo,
          notes: w.notes,
          lossAmount: w.lossAmount,
          batchNumber: w.batchNumber,
          isProductionFailed: isProdFailed
        }
      });
    });

    formattedUsages.forEach(u => {
      if (u.isCancelled) {
        timelineEvents.push({
          id: `usage-${u.id}`,
          type: 'PRODUCTION_USAGE',
          title: `Production Run Cancelled: ${u.batchNumber}`,
          subtitle: `Batch was cancelled (Allocated ${u.actualUsedQty} ${rm.unitId} released back to stock) • ${u.productName}`,
          timestamp: u.date,
          status: 'CANCELLED',
          badgeColor: 'rose',
          user: 'Production System',
          metadata: {
            batchId: u.batchId,
            batchNumber: u.batchNumber,
            productName: u.productName,
            totalCost: 0,
            isCancelled: true,
            batchStatus: 'Cancelled'
          }
        });
      } else {
        const isCompleted = ['completed', 'qc_exempt', 'closed', 'yield completed', 'yielded'].includes(String(u.batchStatus || '').toLowerCase()) ||
          String(u.usageStatus || '').toUpperCase() === 'CONSUMED';
        timelineEvents.push({
          id: `usage-${u.id}`,
          type: 'PRODUCTION_USAGE',
          title: isCompleted
            ? `Consumed in Production (Yield Completed): ${u.actualUsedQty} ${rm.unitId}${u.altActualUsedQty ? ` (${u.altActualUsedQty.toLocaleString()} ${rm.alternateUom})` : ''}`
            : `In Progress (Allocated for Production): ${u.actualUsedQty} ${rm.unitId}${u.altActualUsedQty ? ` (${u.altActualUsedQty.toLocaleString()} ${rm.alternateUom})` : ''}`,
          subtitle: `Production No: ${u.batchReferenceNo && u.batchReferenceNo !== 'N/A' ? u.batchReferenceNo : u.batchNumber} • ${u.productName} • Status: ${u.batchStatus}`,
          timestamp: u.date,
          status: isCompleted ? 'YIELD_COMPLETED' : 'IN_PROGRESS',
          badgeColor: isCompleted ? 'emerald' : 'yellow',
          user: 'Production System',
          metadata: {
            batchId: u.batchId,
            productionNo: u.batchReferenceNo && u.batchReferenceNo !== 'N/A' ? u.batchReferenceNo : u.batchNumber,
            batchNumber: u.batchNumber,
            productName: u.productName,
            totalCost: u.totalCost,
            isCancelled: false,
            batchStatus: u.batchStatus
          }
        });
      }
    });

    formattedReturns.forEach(r => {
      timelineEvents.push({
        id: `return-${r.id}`,
        type: 'PURCHASE_RETURN',
        title: `Purchase Return: ${r.returnQty} ${rm.unitId}`,
        subtitle: `Reason: ${r.returnReason} • Ref: ${r.referenceNo}`,
        timestamp: r.returnDate,
        status: r.status,
        badgeColor: 'red',
        user: r.createdByName,
        metadata: {
          returnId: r.id,
          poId: r.poId,
          grnId: r.grnId,
          referenceNo: r.referenceNo,
          supplier: r.supplierName,
          reason: r.reasonDescription
        }
      });
    });

    // Fetch Items of Same Category
    const categoryItems = await prisma.rawMaterial.findMany({
      where: {
        categoryId: rm.categoryId,
        id: { not: rm.id }
      },
      select: {
        id: true,
        code: true,
        name: true,
        unitId: true,
        currentStock: true,
        ratePerUnit: true,
        alertLevel: true
      },
      take: 25,
      orderBy: { code: 'asc' }
    });

    // Calculate Live FIFO PO Lot-Based Closing Stock Value
    let remainingValStock = currentStock;
    let closingStockValue = 0;
    const historyContributingPOs = [];

    for (const p of formattedPurchases) {
      if (remainingValStock <= 0) break;
      const q = Number(p.orderedQty || 0);
      const r = Number(p.unitPriceWithGst || p.unitPrice || 0);
      if (q > 0 && r > 0) {
        const allocQty = Math.min(remainingValStock, q);
        const fraction = allocQty / q;
        const lineTotal = (Number(p.itemTotal || (q * r))) * fraction;
        closingStockValue += lineTotal;
        historyContributingPOs.push({
          poRef: p.referenceNo,
          poDate: p.orderDate || p.createdAt,
          supplierName: p.supplierName,
          allocatedQty: allocQty,
          orderedQty: q,
          unitPrice: p.unitPrice,
          unitPriceWithGst: p.unitPriceWithGst,
          total: Math.round(lineTotal * 100) / 100
        });
        remainingValStock -= allocQty;
      }
    }

    if (remainingValStock > 0 && formattedPurchases.length > 0) {
      const lastP = formattedPurchases[formattedPurchases.length - 1];
      const r = Number(lastP.unitPriceWithGst || lastP.unitPrice || 0);
      const lineTotal = remainingValStock * r;
      closingStockValue += lineTotal;
      historyContributingPOs.push({
        poRef: (lastP.referenceNo || 'PO') + ' (Est)',
        poDate: lastP.orderDate || lastP.createdAt,
        supplierName: lastP.supplierName,
        allocatedQty: remainingValStock,
        orderedQty: Number(lastP.orderedQty || 0),
        unitPrice: lastP.unitPrice,
        unitPriceWithGst: lastP.unitPriceWithGst,
        total: Math.round(lineTotal * 100) / 100
      });
    } else if (remainingValStock > 0 && formattedPurchases.length === 0) {
      const stdRate = Number(rm.ratePerUnit || 0);
      closingStockValue = currentStock * stdRate;
      if (stdRate > 0) {
        historyContributingPOs.push({
          poRef: 'Master Standard Rate',
          poDate: rm.createdAt,
          supplierName: 'Standard Cost',
          allocatedQty: currentStock,
          orderedQty: currentStock,
          unitPrice: stdRate,
          unitPriceWithGst: stdRate,
          total: Math.round(closingStockValue * 100) / 100
        });
      }
    }

    closingStockValue = Math.round(closingStockValue * 100) / 100;

    const latestPurchaseRate = latestPurchase
      ? Number(latestPurchase.unitPriceWithGst || latestPurchase.unitPrice || 0)
      : Number(rm.ratePerUnit || 0);

    const avgCostPrice = totalPurchasedQty > 0
      ? Math.round((totalPurchasedValue / totalPurchasedQty) * 100) / 100
      : (latestPurchaseRate || Number(rm.ratePerUnit || 0));

    const lastPurchaseInfo = formattedPurchases[0] ? {
      date: formattedPurchases[0].invoiceDate || formattedPurchases[0].orderDate,
      partyName: formattedPurchases[0].supplierName,
      quantity: formattedPurchases[0].orderedQty,
      uom: formattedPurchases[0].uom || rm.unitId,
      rate: formattedPurchases[0].unitPriceWithGst || formattedPurchases[0].unitPrice,
      baseRate: formattedPurchases[0].unitPrice,
      gstPercentage: formattedPurchases[0].gstPercentage,
      amount: formattedPurchases[0].itemTotal,
      referenceNo: formattedPurchases[0].referenceNo,
      batches: formattedPurchases[0].batches,
      batchNumbersStr: formattedPurchases[0].batchNumbersStr
    } : (formattedGRN[0] ? {
      date: formattedGRN[0].receivedDate,
      partyName: formattedGRN[0].supplierName,
      quantity: formattedGRN[0].actualReceivedQty,
      uom: rm.unitId,
      rate: ratePerUnit,
      baseRate: ratePerUnit,
      gstPercentage: 0,
      amount: formattedGRN[0].actualReceivedQty * ratePerUnit,
      referenceNo: formattedGRN[0].referenceNo
    } : null);

    const lastIssueInfo = formattedUsages[0] ? {
      date: formattedUsages[0].date,
      partyName: `${formattedUsages[0].batchNumber} • ${formattedUsages[0].productName}`,
      quantity: formattedUsages[0].actualUsedQty,
      uom: rm.unitId,
      rate: formattedUsages[0].unitCost,
      amount: formattedUsages[0].totalCost,
      type: 'PRODUCTION_ISSUE'
    } : (formattedWaste[0] ? {
      date: formattedWaste[0].date,
      partyName: `Wastage (${formattedWaste[0].referenceNo})`,
      quantity: formattedWaste[0].quantity,
      uom: rm.unitId,
      rate: formattedWaste[0].lossAmount && formattedWaste[0].quantity ? formattedWaste[0].lossAmount / formattedWaste[0].quantity : 0,
      amount: formattedWaste[0].lossAmount,
      type: 'WASTE'
    } : null);

    res.json({
      material: {
        id: rm.id,
        name: rm.name,
        printName: rm.printName || rm.name,
        code: rm.code,
        category: rm.category?.name || 'General',
        categoryId: rm.categoryId,
        categoryCode: rm.category?.code || null,
        unit: rm.unitId,
        unitId: rm.unitId,
        consumptionUnit: rm.consumptionUnit || null,
        hasAlternateUom: Boolean(rm.hasAlternateUom),
        alternateUom: rm.alternateUom || null,
        baseUomQty: Number(rm.baseUomQty || 1),
        alternateUomQty: Number(rm.alternateUomQty || 1),
        conversionFactor: Number(rm.conversionFactor || 1),
        currentStock,
        ratePerUnit,
        masterRate: Number(rm.ratePerUnit || 0),
        stockValue: closingStockValue,
        alertLevel,
        stockHealth,
        openingStock: Number(rm.openingStock || 0),
        hsnCode: rm.hsnCode || 'N/A',
        description: rm.description || '',
        createdAt: rm.createdAt,
        updatedAt: rm.updatedAt,
      },
      summary: {
        hasHistory,
        currentStock,
        stockHealth,
        totalPurchasedQty,
        totalPurchasedValue,
        totalInwardedQty,
        totalConsumedQty,
        totalConsumedCost,
        totalAllocatedQty,
        completedBatchCount: completedUsages.length,
        inProgressBatchCount: inProgressUsages.length,
        cancelledBatchCount: cancelledUsages.length,
        totalAdjustmentAddition,
        totalAdjustmentSubtraction,
        netAdjustedQty,
        totalWastedQty,
        totalWastedLoss,
        totalResaleQty,
        totalResaleAmount,
        resaleCount: formattedResales.length
      },
      costingSummary: {
        avgCostPrice,
        latestPurchaseRate,
        standardCost: Number(rm.ratePerUnit || 0),
        closingBalance: currentStock,
        closingValue: closingStockValue,
        costingMethod: 'Avg. Cost',
        marketValuationMethod: 'Avg. Price',
        lastPurchase: lastPurchaseInfo,
        lastIssue: lastIssueInfo
      },
      categoryItems: categoryItems.map(item => ({
        id: item.id,
        code: item.code,
        name: item.name,
        quantity: Number(item.currentStock || 0),
        uom: item.unitId,
        cost: Number(item.ratePerUnit || 0),
        totalValue: Math.round((Number(item.currentStock || 0) * Number(item.ratePerUnit || 0)) * 100) / 100
      })),
      timeline: timelineEvents.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp)),
      purchases: formattedPurchases,
      grnReceipts: formattedGRN,
      batches: formattedBatches,
      labReports: formattedLabReports,
      stockAdjustments: formattedAdjustments,
      wasteRecords: formattedWaste,
      productionUsages: formattedUsages,
      purchaseReturns: formattedReturns,
      resales: formattedResales,
      contributingPOs: historyContributingPOs
    });
  } catch (error) {
    next(error);
  }
};

exports.uploadPaymentImage = async (req, res, next) => {
  try {
    const { image, referenceNo, oldImage } = req.body;
    if (!image) {
      return res.status(400).json({ error: 'Image data is required' });
    }
    const savedPath = savePaymentImageToDisk(image, referenceNo || 'PAYMENT', oldImage);
    if (!savedPath) {
      return res.status(500).json({ error: 'Failed to save payment proof image to server disk' });
    }
    res.json({ success: true, url: savedPath });
  } catch (error) {
    next(error);
  }
};

exports.updatePOSupplierInvoice = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { 
      invoiceFile, 
      supplierInvoiceFile, 
      invoiceFiles, 
      removedFiles, 
      supplierInvoiceNo, 
      supplierInvoiceDate 
    } = req.body;

    const po = await prisma.rawMaterialPO.findFirst({
      where: {
        OR: [
          { id },
          { referenceNo: id }
        ]
      }
    });

    if (!po) {
      return res.status(404).json({ error: 'Purchase Order not found' });
    }

    const cleanRef = String(po.referenceNo || po.id || 'PO').replace(/[^a-zA-Z0-9_-]/g, '_');
    const updateData = {};

    if (supplierInvoiceNo !== undefined) {
      updateData.supplierInvoiceNo = supplierInvoiceNo ? String(supplierInvoiceNo).trim() : null;
    }

    if (supplierInvoiceDate !== undefined) {
      updateData.supplierInvoiceDate = supplierInvoiceDate ? new Date(supplierInvoiceDate) : null;
    }

    // 1. Prune explicitly removed files from disk
    if (Array.isArray(removedFiles) && removedFiles.length > 0) {
      for (const remPath of removedFiles) {
        if (typeof remPath === 'string') {
          deletePaymentImageFromDisk(remPath);
        }
      }
    }

    // 2. Handle Multi-file uploads / updates
    if (Array.isArray(invoiceFiles)) {
      const processedFiles = [];

      for (const item of invoiceFiles) {
        if (!item) continue;
        let fileUrl = item.url || null;
        let fileName = (item.name || `Invoice_${cleanRef}`).trim();
        let fileType = item.type || (fileUrl && fileUrl.toLowerCase().includes('.pdf') ? 'application/pdf' : 'image/jpeg');
        let fileSize = item.size || 'Attached file';
        const idVal = item.id || `file_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
        const uploadedAtVal = item.uploadedAt || new Date().toISOString();

        // If file has a new base64 payload, save to disk in dedicated PO folder: uploads/invoices/{cleanRef}/
        if (item.dataUrl && typeof item.dataUrl === 'string' && item.dataUrl.startsWith('data:')) {
          const savedPath = saveSupplierInvoiceToDisk(item.dataUrl, cleanRef, null, fileName);
          if (savedPath) {
            fileUrl = savedPath;
            if (item.dataUrl.startsWith('data:application/pdf')) {
              fileType = 'application/pdf';
            } else {
              fileType = 'image/jpeg';
            }
          }
        } else if (fileUrl && item.isRenamed && fileName) {
          // File was renamed by user on disk
          const renamedUrl = renameInvoiceFileOnDisk(fileUrl, fileName, cleanRef);
          if (renamedUrl) fileUrl = renamedUrl;
        }

        if (fileUrl) {
          processedFiles.push({
            id: idVal,
            name: fileName,
            url: fileUrl,
            size: fileSize,
            type: fileType,
            uploadedAt: uploadedAtVal
          });
        }
      }

      if (processedFiles.length === 0) {
        // All files were removed -> purge old files from disk
        if (po.supplierInvoiceFile) {
          deletePaymentImageFromDisk(po.supplierInvoiceFile);
        }
        updateData.supplierInvoiceFile = null;
      } else {
        updateData.supplierInvoiceFile = JSON.stringify(processedFiles);
      }
    } else {
      // 3. Fallback: Legacy single-file mode
      const incomingFile = invoiceFile !== undefined ? invoiceFile : supplierInvoiceFile;
      if (incomingFile !== undefined) {
        if (incomingFile && typeof incomingFile === 'string' && incomingFile.startsWith('data:')) {
          const savedPath = saveSupplierInvoiceToDisk(
            incomingFile,
            cleanRef,
            po.supplierInvoiceFile
          );
          const isPdf = incomingFile.startsWith('data:application/pdf') || (savedPath && savedPath.toLowerCase().includes('.pdf'));
          const singleItem = [{
            id: `file_${Date.now()}`,
            name: `Supplier_Invoice_${cleanRef}.${isPdf ? 'pdf' : 'jpg'}`,
            url: savedPath,
            size: 'Attached file',
            type: isPdf ? 'application/pdf' : 'image/jpeg',
            uploadedAt: new Date().toISOString()
          }];
          updateData.supplierInvoiceFile = JSON.stringify(singleItem);
        } else if (incomingFile === null || incomingFile === '') {
          if (po.supplierInvoiceFile) {
            deletePaymentImageFromDisk(po.supplierInvoiceFile);
          }
          updateData.supplierInvoiceFile = null;
        } else if (typeof incomingFile === 'string' && (incomingFile.startsWith('/uploads/') || incomingFile.startsWith('http'))) {
          updateData.supplierInvoiceFile = incomingFile;
        }
      }
    }

    const updated = await prisma.rawMaterialPO.update({
      where: { id: po.id },
      data: updateData,
      include: {
        uom: true,
        supplier: true
      }
    });

    res.json({
      success: true,
      message: 'Supplier invoice documents updated successfully',
      po: {
        ...updated,
        supplierName: updated.supplier?.name || updated.supplier?.contactPerson || '—',
        paidAmount: parseFloat(updated.paidAmount || 0),
        supplierInvoiceFile: updated.supplierInvoiceFile || null
      }
    });
  } catch (error) {
    next(error);
  }
};

async function computeRmStockCore(queryParams = {}) {
  const {
    period = 'all',
    startDate,
    endDate,
    categoryId,
    search
  } = queryParams;

    const now = new Date();
    let rangeStart = null;
    let rangeEnd = null;
    let periodLabel = 'All Time';
    let periodDateRange = 'All Time';

    const fmtDate = (d) => {
      if (!d) return '';
      return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    };

    if (period === 'today') {
      rangeStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
      rangeEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      periodLabel = 'Today';
      periodDateRange = `${fmtDate(rangeStart)} (00:00 - 23:59)`;
    } else if (period === 'this_year') {
      rangeStart = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
      rangeEnd = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
      periodLabel = 'This Year';
      periodDateRange = `${fmtDate(rangeStart)} to ${fmtDate(rangeEnd)}`;
    } else if (period === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      rangeStart = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 0, 0, 0, 0);
      rangeEnd = new Date(y.getFullYear(), y.getMonth(), y.getDate(), 23, 59, 59, 999);
      periodLabel = 'Yesterday';
      periodDateRange = `${fmtDate(rangeStart)} (00:00 - 23:59)`;
    } else if (period === 'this_week') {
      const dayOfWeek = (now.getDay() + 6) % 7; // Monday = 0
      const monday = new Date(now);
      monday.setDate(monday.getDate() - dayOfWeek);
      monday.setHours(0, 0, 0, 0);
      rangeStart = monday;
      rangeEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
      periodLabel = 'This Week';
      periodDateRange = `${fmtDate(rangeStart)} to ${fmtDate(rangeEnd)}`;
    } else if (period === 'last_week') {
      const dayOfWeek = (now.getDay() + 6) % 7;
      const lastMonday = new Date(now);
      lastMonday.setDate(lastMonday.getDate() - dayOfWeek - 7);
      lastMonday.setHours(0, 0, 0, 0);
      const lastSunday = new Date(lastMonday);
      lastSunday.setDate(lastSunday.getDate() + 6);
      lastSunday.setHours(23, 59, 59, 999);
      rangeStart = lastMonday;
      rangeEnd = lastSunday;
      periodLabel = 'Last Week';
      periodDateRange = `${fmtDate(rangeStart)} to ${fmtDate(rangeEnd)}`;
    } else if (period === 'this_month') {
      rangeStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
      rangeEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
      periodLabel = 'This Month';
      periodDateRange = `${fmtDate(rangeStart)} to ${fmtDate(rangeEnd)}`;
    } else if (period === 'last_month') {
      rangeStart = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
      rangeEnd = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
      periodLabel = 'Last Month';
      periodDateRange = `${fmtDate(rangeStart)} to ${fmtDate(rangeEnd)}`;
    } else if (period === 'custom' || startDate || endDate) {
      if (startDate) {
        const parts = String(startDate).split('-');
        if (parts.length === 3) {
          rangeStart = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 0, 0, 0, 0);
        } else {
          rangeStart = new Date(startDate);
        }
      }
      if (endDate) {
        const parts = String(endDate).split('-');
        if (parts.length === 3) {
          rangeEnd = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 23, 59, 59, 999);
        } else {
          rangeEnd = new Date(endDate);
        }
      }
      periodLabel = 'Custom Range';
      periodDateRange = `${fmtDate(rangeStart) || 'Start'} to ${fmtDate(rangeEnd) || 'End'}`;
    } else {
      periodLabel = 'All Time';
      periodDateRange = `Lifetime stock up to ${fmtDate(now)}`;
    }

    const inRange = (d) => {
      if (!rangeStart && !rangeEnd) return true;
      if (!d) return false;
      const t = new Date(d).getTime();
      if (rangeStart && t < rangeStart.getTime()) return false;
      if (rangeEnd && t > rangeEnd.getTime()) return false;
      return true;
    };

    const isAfterRange = (d) => {
      if (!rangeEnd) return false;
      if (!d) return false;
      return new Date(d).getTime() > rangeEnd.getTime();
    };

    // Parallel fetch of all raw materials, POs, and transaction sources
    const [
      rms,
      pos,
      grnItems,
      usages,
      adjustments,
      wasteItems,
      returns,
      resaleItems,
      rmLines,
      batchProductAllocs
    ] = await Promise.all([
      prisma.rawMaterial.findMany({
        include: { category: true, uoms: true },
        orderBy: { code: 'asc' }
      }),
      prisma.rawMaterialPO.findMany({
        where: { status: { not: 'DELETED' } },
        include: {
          supplier: { select: { id: true, name: true, phone: true } },
          user: { select: { id: true, name: true } },
          grnReceives: {
            include: {
              items: true,
              receiver: { select: { id: true, name: true } }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.gRNReceiveItem.findMany({
        include: {
          grn: {
            include: {
              po: {
                select: {
                  id: true,
                  referenceNo: true,
                  supplier: { select: { id: true, name: true } },
                  supplierInvoiceNo: true,
                  supplierInvoiceDate: true
                }
              },
              receiver: { select: { id: true, name: true } },
              inventoryBatches: { select: { id: true, batchNumber: true } }
            }
          }
        },
        orderBy: { id: 'desc' }
      }),
      prisma.productionBatchRMUsage.findMany({
        include: {
          batch: {
            select: {
              id: true,
              batchNo: true,
              referenceNo: true,
              status: true,
              approvalStatus: true,
              cancelledAt: true,
              deletedAt: true,
              startDate: true,
              startedAt: true,
              createdAt: true,
              startedBy: true,
              completeDate: true,
              completedAt: true,
              product: { select: { id: true, name: true, sku: true } }
            }
          },
          rawMaterial: true
        }
      }),
      prisma.rMStockAdjustment.findMany({
        include: {
          user: { select: { id: true, name: true, role: true } }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.rMWasteItem.findMany({
        include: {
          waste: {
            select: {
              id: true,
              referenceNo: true,
              date: true,
              note: true,
              responsibleUser: { select: { id: true, name: true } }
            }
          }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.purchaseReturn.findMany({
        include: {
          po: {
            select: {
              id: true,
              referenceNo: true,
              supplier: { select: { id: true, name: true } }
            }
          },
          creator: { select: { id: true, name: true } }
        },
        orderBy: { createdAt: 'desc' }
      }),
      prisma.customerOrderItem.findMany({
        where: {
          rawMaterialId: { not: null },
          order: {
            deletedAt: null,
            type: { in: ['Invoice', 'Tax Invoice', 'POS', 'INVOICE', 'TAX_INVOICE', 'Tax_Invoice', 'pos'] },
            status: { notIn: ['Cancelled', 'Draft'] }
          }
        },
        include: {
          order: {
            select: {
              id: true,
              docNo: true,
              referenceNo: true,
              type: true,
              status: true,
              customer: { select: { id: true, name: true } },
              createdAt: true
            }
          }
        },
        orderBy: { id: 'desc' }
      }),
      prisma.$queryRawUnsafe(`
        SELECT
          rl.id, rl.batch_id, rl.raw_material_id, rl.uom, rl.required_qty, rl.taken_qty,
          rl.unit_rate, rl.total_cost,
          pb.batch_no, pb.reference_no, pb.status AS batch_status, pb.approval_status,
          pb.cancelled_at, pb.deleted_at, pb.start_date, pb.started_at, pb.created_at,
          pb.started_by, pb.complete_date, pb.completed_at,
          fp.id AS product_id, fp.name AS product_name, fp.sku AS product_sku
        FROM production_batch_rm_line rl
        JOIN production_batches pb ON pb.id = rl.batch_id
        LEFT JOIN products fp ON fp.id = pb.product_id
        WHERE pb.deleted_at IS NULL
      `).catch(() => []),
      prisma.$queryRawUnsafe(`
        SELECT
          pa.id, pa.batch_id, pa.day_no, pa.product_id, pa.product_rms,
          pb.batch_no, pb.reference_no, pb.status AS batch_status, pb.approval_status,
          pb.cancelled_at, pb.deleted_at, pb.start_date, pb.started_at, pb.created_at,
          pb.started_by, pb.complete_date, pb.completed_at,
          pbd.status AS day_status, pbd.production_date AS day_production_date,
          fp.name AS product_name, fp.sku AS product_sku
        FROM production_batch_allocation pa
        JOIN production_batches pb ON pb.id = pa.batch_id
        LEFT JOIN production_batch_days pbd ON pbd.batch_id = pa.batch_id AND pbd.day_no = COALESCE(pa.day_no, 1)
        LEFT JOIN products fp ON fp.id = COALESCE(pa.product_id, pb.product_id)
        WHERE pb.deleted_at IS NULL
          AND pb.cancelled_at IS NULL
          AND LOWER(COALESCE(pb.status, '')) NOT IN ('draft', 'planned', 'scheduled', 'pending', 'cancelled')
      `).catch(() => [])
    ]);

    // Build Fast Lookup Maps for Raw Materials (ID, Code, Name)
    const rmById = new Map();
    const rmByCode = new Map();
    const rmByName = new Map();
    const rmTxMap = new Map();

    rms.forEach(rm => {
      rmById.set(rm.id, rm);
      if (rm.code) rmByCode.set(rm.code.trim().toUpperCase(), rm);
      if (rm.name) rmByName.set(rm.name.trim().toLowerCase(), rm);

      rmTxMap.set(rm.id, {
        periodIn: 0,
        periodOut: 0,
        postPeriodIn: 0,
        postPeriodOut: 0,
        lifetimeIn: 0,
        lifetimeOut: 0,
        inProgressStock: 0,
        inProgressBatches: [],
        labRejectedQty: 0,
        labRejectedCount: 0,
        transactions: [],
        lastIn: null,
        lastOut: null
      });
    });

    const findRm = (idOrCodeOrName) => {
      if (!idOrCodeOrName) return null;
      const str = String(idOrCodeOrName).trim();
      if (rmById.has(str)) return rmById.get(str);
      if (rmByCode.has(str.toUpperCase())) return rmByCode.get(str.toUpperCase());
      if (rmByName.has(str.toLowerCase())) return rmByName.get(str.toLowerCase());
      return null;
    };

    // Calculate Real-Time PO Line Lots for Stock Valuation & Historical Transaction Rates
    const rmRateMap = new Map();
    const rmPoLinesMap = new Map();
    const rmPoRateByPoMap = new Map();

    const recordPoRate = (po, rmId, rateInfo) => {
      if (!po?.id || !rmId) return;
      rmPoRateByPoMap.set(`${po.id}_${rmId}`, rateInfo);
      if (!rmPoRateByPoMap.has(po.id)) {
        rmPoRateByPoMap.set(po.id, rateInfo);
      }
    };

    for (const po of pos) {
      const poStatus = String(po.status || '').toUpperCase();
      if (poStatus === 'DELETED' || poStatus === 'PENDING' || poStatus === 'DRAFT') continue;

      if (Array.isArray(po.items) && po.items.length > 0) {
        for (const item of po.items) {
          const matched = findRm(item.id) || findRm(item.rmId) || findRm(item.name);
          if (matched) {
            const unitPrice = Number(item.unitPrice || 0);
            const gstApplicable = item.gstApplicable !== false && Number(item.gstPercentage || item.gstPercent || 0) > 0;
            const gstPct = gstApplicable ? Number(item.gstPercentage || item.gstPercent || 0) : 0;
            const poLineQty = Number(item.quantity || 0);
            const poLineSubtotal = Number(item.subtotal || 0) || (poLineQty > 0 ? (poLineQty * unitPrice) : (Number(item.total) || unitPrice));
            const lineTax = gstApplicable ? Math.round((poLineSubtotal * (gstPct / 100)) * 100) / 100 : 0;
            const poLineTotalWithTax = poLineSubtotal + lineTax;

            const rateWithoutTax = poLineQty > 0 ? (poLineSubtotal / poLineQty) : unitPrice;
            const rateWithTax = poLineQty > 0 ? (poLineTotalWithTax / poLineQty) : (unitPrice * (1 + gstPct / 100));

            // Record latest PO rate if not yet recorded (pos is ordered desc by createdAt)
            if (!rmRateMap.has(matched.id) && (rateWithoutTax > 0 || rateWithTax > 0)) {
              rmRateMap.set(matched.id, {
                rateWithoutTax: Math.round(rateWithoutTax * 100) / 100,
                rateWithTax: Math.round(rateWithTax * 100) / 100,
                baseRate: Math.round(rateWithoutTax * 100) / 100,
                rate: Math.round(rateWithTax * 100) / 100,
                gstPercentage: gstPct,
                gstApplicable,
                poRef: po.referenceNo,
                poId: po.id,
                poDate: po.createdAt,
                supplierName: po.supplier?.name || '',
                poLineQty,
                poLineSubtotal,
                poLineTotalWithTax
              });
            }

            // Append PO line lot & record exact rate for this PO
            if (rateWithoutTax > 0 || rateWithTax > 0) {
              recordPoRate(po, matched.id, {
                rate: Math.round(rateWithTax * 100) / 100,
                rateWithoutTax: Math.round(rateWithoutTax * 100) / 100,
                poLineQty,
                totalWithTax: Math.round(poLineTotalWithTax * 100) / 100
              });
            }
            if (poLineQty > 0 && (rateWithoutTax > 0 || rateWithTax > 0)) {
              if (!rmPoLinesMap.has(matched.id)) {
                rmPoLinesMap.set(matched.id, []);
              }
              rmPoLinesMap.get(matched.id).push({
                poRef: po.referenceNo,
                poId: po.id,
                poDate: po.createdAt,
                supplierName: po.supplier?.name || '',
                qty: poLineQty,
                unitPrice: Math.round(rateWithoutTax * 100) / 100,
                unitPriceWithGst: Math.round(rateWithTax * 100) / 100,
                gstPercentage: gstPct,
                gstApplicable,
                subtotal: Math.round(poLineSubtotal * 100) / 100,
                tax: lineTax,
                totalWithTax: Math.round(poLineTotalWithTax * 100) / 100
              });
            }
          }
        }
      } else {
        const matched = findRm(po.rmId) || findRm(po.name);
        if (matched) {
          const qty = Number(po.quantity || 1);
          const poSubtotal = Number(po.subtotal) || Number(po.amount || 0);
          const poGrandTotal = Number(po.grandTotal) || Number(po.amount || 0);
          const rateWithoutTax = qty > 0 ? poSubtotal / qty : poSubtotal;
          const rateWithTax = qty > 0 ? poGrandTotal / qty : poGrandTotal;
          const gstApplicable = poGrandTotal > poSubtotal;
          const gstPct = rateWithoutTax > 0 ? Math.round(((rateWithTax - rateWithoutTax) / rateWithoutTax) * 100) : 0;
          const lineTax = Math.round((poGrandTotal - poSubtotal) * 100) / 100;

          if (!rmRateMap.has(matched.id) && (rateWithoutTax > 0 || rateWithTax > 0)) {
            rmRateMap.set(matched.id, {
              rateWithoutTax: Math.round(rateWithoutTax * 100) / 100,
              rateWithTax: Math.round(rateWithTax * 100) / 100,
              baseRate: Math.round(rateWithoutTax * 100) / 100,
              rate: Math.round(rateWithTax * 100) / 100,
              gstPercentage: gstPct,
              gstApplicable,
              poRef: po.referenceNo,
              poId: po.id,
              poDate: po.createdAt,
              supplierName: po.supplier?.name || '',
              poLineQty: qty,
              poLineSubtotal: poSubtotal,
              poLineTotalWithTax: poGrandTotal
            });
          }

          if (rateWithoutTax > 0 || rateWithTax > 0) {
            recordPoRate(po, matched.id, {
              rate: Math.round(rateWithTax * 100) / 100,
              rateWithoutTax: Math.round(rateWithoutTax * 100) / 100,
              poLineQty: qty,
              totalWithTax: Math.round(poGrandTotal * 100) / 100
            });
          }

          if (qty > 0 && (rateWithoutTax > 0 || rateWithTax > 0)) {
            if (!rmPoLinesMap.has(matched.id)) {
              rmPoLinesMap.set(matched.id, []);
            }
            rmPoLinesMap.get(matched.id).push({
              poRef: po.referenceNo,
              poId: po.id,
              poDate: po.createdAt,
              supplierName: po.supplier?.name || '',
              qty,
              unitPrice: Math.round(rateWithoutTax * 100) / 100,
              unitPriceWithGst: Math.round(rateWithTax * 100) / 100,
              gstPercentage: gstPct,
              gstApplicable,
              subtotal: Math.round(poSubtotal * 100) / 100,
              tax: lineTax,
              totalWithTax: Math.round(poGrandTotal * 100) / 100
            });
          }
        }
      }
    }

    const allTransactions = [];

    // 1. Process GRN Receipts (Warehouse Physical Inward Receipts)
    for (const item of grnItems) {
      const rm = findRm(item.rmId) || findRm(item.rmName);
      if (!rm) continue;

      const target = rmTxMap.get(rm.id);
      const supplierInvNo = item.grn?.po?.supplierInvoiceNo || item.grn?.invoiceNumber || null;
      const supplierInvDate = item.grn?.po?.supplierInvoiceDate || item.grn?.invoiceDate || null;
      const receivedDate = item.grn?.receivedDate || item.createdAt;
      // Inward receipts: primary movement date is supplier invoice date when available
      const date = supplierInvDate || receivedDate;
      const qty = Number(item.actualReceivedQty || item.expectedQty || 0);
      const isPeriod = inRange(date);
      const isAfter = isAfterRange(date);
      const grnRef = item.grn?.referenceNo || 'GRN';
      const poRef = item.grn?.po?.referenceNo || 'PO';
      const poId = item.grn?.po?.id || null;
      const grnId = item.grn?.id || null;
      const supplierName = item.grn?.po?.supplier?.name || 'Vendor Receipt';
      const batchNo = item.batchNumber || item.grn?.inventoryBatches?.[0]?.batchNumber || '—';

      const isLabRejected = String(item.grn?.status || '').toUpperCase().includes('REJECT') ||
                            String(item.inspectionStatus || '').toUpperCase() === 'REJECTED' ||
                            Number(item.rejectedQty || 0) > 0;
      const labStatus = isLabRejected ? 'LAB_REJECTED' : (String(item.grn?.status || '').toUpperCase().includes('APPROVED') ? 'LAB_APPROVED' : (item.grn?.status || 'PENDING_LAB'));
      const rejectionReason = item.rejectionReason || item.grn?.discrepancyNotes || null;
      const rejectedQty = Number(item.rejectedQty || 0);

      if (isLabRejected) {
        target.labRejectedQty += (rejectedQty || qty);
        target.labRejectedCount += 1;
      }

      target.lifetimeIn += qty;

      const specificPoRate = poId
        ? (rmPoRateByPoMap.get(`${poId}_${rm.id}`) || rmPoRateByPoMap.get(poId))
        : null;
      const rate = specificPoRate ? specificPoRate.rate : (rmRateMap.get(rm.id)?.rate || Number(rm.ratePerUnit || 0));
      const amount = (specificPoRate && specificPoRate.poLineQty > 0 && Math.abs(qty - specificPoRate.poLineQty) < 0.001)
        ? specificPoRate.totalWithTax
        : Math.round(qty * rate * 100) / 100;

      const invDateFormatted = supplierInvDate ? new Date(supplierInvDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : null;

      const tx = {
        id: `grn-${item.id}`,
        rawMaterialId: rm.id,
        rawMaterialCode: rm.code,
        rawMaterialName: rm.name,
        category: rm.category?.name || 'Uncategorised',
        uom: rm.unitId,
        date,
        receivedDate,
        flow: 'IN',
        type: 'GRN',
        typeLabel: isLabRejected ? 'GRN Inward (Lab Rejected)' : 'GRN Inward Receipt',
        quantity: qty,
        rate,
        amount,
        referenceNo: grnRef,
        poReferenceNo: poRef,
        poNumber: poRef,
        grnNumber: grnRef,
        poId,
        grnId,
        batchNumber: batchNo,
        partyName: `Vendor: ${supplierName}`,
        supplierName,
        supplierInvoiceNo: supplierInvNo,
        supplierInvoiceDate: supplierInvDate,
        user: item.grn?.receiver?.name || 'Store Receiver',
        labStatus,
        isLabRejected,
        rejectedQty,
        rejectionReason,
        notes: `PO: ${poRef} | GRN: ${grnRef} | Challan: ${item.grn?.challanNumber || 'N/A'} | Invoice: ${supplierInvNo || item.grn?.invoiceNumber || 'N/A'}${invDateFormatted ? ` (${invDateFormatted})` : ''}${rejectionReason ? ` | QC: ${rejectionReason}` : ''}`,
        compositeComment: `PO Number: ${poRef} | GRN Number: ${grnRef}${invDateFormatted ? ` | Supplier Inv Date: ${invDateFormatted}` : ''}${supplierInvNo ? ` | Inv No: ${supplierInvNo}` : ''} | Batch: ${batchNo} | Qty: ${qty} ${rm.unitId || ''} | Rate: ₹${rate.toFixed(2)} | Amount: ₹${amount.toFixed(2)} | Lab/QC: ${labStatus}${rejectionReason ? ` | Rejection: ${rejectionReason}` : ''}`
      };

      if (!target.lastIn || new Date(date) > new Date(target.lastIn.date)) {
        target.lastIn = { date, ref: grnRef, qty, party: supplierName, poId, grnId, isLabRejected, labStatus, supplierInvoiceDate: supplierInvDate, receivedDate };
      }

      if (isPeriod) {
        target.periodIn += qty;
        target.transactions.push(tx);
        allTransactions.push(tx);
      } else if (isAfter) {
        target.postPeriodIn += qty;
      }
    }

    // 2. Process Purchase Orders without GRN (Procured & In-Transit Purchases)
    // Never include PENDING or DRAFT POs in stock or inward movements
    for (const po of pos) {
      if (po.status === 'PENDING' || po.status === 'DRAFT') continue;
      const hasGRN = Array.isArray(po.grnReceives) && po.grnReceives.length > 0;
      if (!hasGRN) {
        const itemsList = Array.isArray(po.items) && po.items.length > 0
          ? po.items
          : [{ id: po.rmId, name: po.name, quantity: po.quantity }];

        for (const pItem of itemsList) {
          const rm = findRm(pItem.id) || findRm(pItem.rmId) || findRm(pItem.name) || findRm(po.rmId) || findRm(po.name);
          if (!rm) continue;

          const target = rmTxMap.get(rm.id);
          const supplierInvNo = po.supplierInvoiceNo || null;
          const supplierInvDate = po.supplierInvoiceDate || null;
          const receivedDate = po.createdAt;
          const date = supplierInvDate || receivedDate;
          const qty = Number(pItem.quantity || po.quantity || 0);
          const isPeriod = inRange(date);
          const isAfter = isAfterRange(date);
          const poRef = po.referenceNo || 'PO';
          const supplierName = po.supplier?.name || 'Vendor';
          const invDateFormatted = supplierInvDate ? new Date(supplierInvDate).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) : null;

          target.lifetimeIn += qty;

          const specificPoRate = po.id
            ? (rmPoRateByPoMap.get(`${po.id}_${rm.id}`) || rmPoRateByPoMap.get(po.id))
            : null;
          const rate = specificPoRate ? specificPoRate.rate : (rmRateMap.get(rm.id)?.rate || Number(rm.ratePerUnit || 0));
          const amount = (specificPoRate && specificPoRate.poLineQty > 0 && Math.abs(qty - specificPoRate.poLineQty) < 0.001)
            ? specificPoRate.totalWithTax
            : Math.round(qty * rate * 100) / 100;

          const tx = {
            id: `po-${po.id}-${pItem.id || 'single'}`,
            rawMaterialId: rm.id,
            rawMaterialCode: rm.code,
            rawMaterialName: rm.name,
            category: rm.category?.name || 'Uncategorised',
            uom: rm.unitId,
            date,
            receivedDate,
            flow: 'IN',
            type: 'PO_PROCUREMENT',
            typeLabel: `PO Inward (${po.status})`,
            quantity: qty,
            rate,
            amount,
            referenceNo: poRef,
            poReferenceNo: poRef,
            poNumber: poRef,
            grnNumber: null,
            poId: po.id,
            grnId: null,
            batchNumber: po.mfgBatchNo || 'PO Ordered',
            partyName: `Vendor: ${supplierName}`,
            supplierName,
            supplierInvoiceNo: supplierInvNo,
            supplierInvoiceDate: supplierInvDate,
            user: po.user?.name || 'Purchase Staff',
            notes: `PO Number: ${poRef} | Status: ${po.status}${invDateFormatted ? ` | Inv Date: ${invDateFormatted}` : ''} | Total: ₹${po.grandTotal || po.amount || 0}`,
            compositeComment: `PO Number: ${poRef}${invDateFormatted ? ` | Supplier Inv Date: ${invDateFormatted}` : ''}${supplierInvNo ? ` | Inv No: ${supplierInvNo}` : ''} | Qty: ${qty} ${rm.unitId || ''} | Status: ${po.status}`
          };

          if (!target.lastIn || new Date(date) > new Date(target.lastIn.date)) {
            target.lastIn = { date, ref: poRef, qty, party: supplierName, poId: po.id, supplierInvoiceDate: supplierInvDate, receivedDate };
          }

          if (isPeriod) {
            target.periodIn += qty;
            target.transactions.push(tx);
            allTransactions.push(tx);
          } else if (isAfter) {
            target.postPeriodIn += qty;
          }
        }
      }
    }

    // 3. Process Production Usages (In-Progress WIP in Yellow + Completed Manufacturing Consumption as OUT)
    const rmLineIdSet = new Set((rmLines || []).map(rl => rl.id));
    const rmLineBatchRmSet = new Set((rmLines || []).map(rl => `${rl.batch_id}_${rl.raw_material_id}`));
    const step1UsageBatchRmSet = new Set();
    const step3ConsumedBatchRmSet = new Set();
    const seenRmLineBatchRmSet = new Set();
    const seenSource3RowSet = new Set();

    for (const u of (usages || [])) {
      const bId = u.batch?.id || u.batchId || null;
      const rId = u.rmId || u.rawMaterial?.id || null;
      if (!bId || !rId) continue;
      const k = `${bId}_${rId}`;
      if (rmLineIdSet.has(u.id) || rmLineBatchRmSet.has(k)) {
        step1UsageBatchRmSet.add(k);
      }
      if (!rmLineIdSet.has(u.id) && String(u.status || '').toUpperCase() === 'CONSUMED') {
        step3ConsumedBatchRmSet.add(k);
      }
    }

    // Prioritize CONSUMED / Completed rows if duplicates exist in production_batch_rm_usage
    const sortedUsages = [...usages].sort((a, b) => {
      const aConsumed = String(a.status || '').toUpperCase() === 'CONSUMED' || String(a.batch?.status || '').toLowerCase().includes('complete');
      const bConsumed = String(b.status || '').toUpperCase() === 'CONSUMED' || String(b.batch?.status || '').toLowerCase().includes('complete');
      return (bConsumed ? 1 : 0) - (aConsumed ? 1 : 0);
    });

    const normalizedProdLines = sortedUsages.map(u => ({
      sourceType: 'usage',
      rawUsageId: u.id,
      sourceId: `usage-${u.id}`,
      rmLookup: [u.rmId, u.rawMaterial?.id, u.rawMaterial?.code, u.rawMaterial?.name],
      batchId: u.batch?.id || u.batchId || null,
      batchNo: u.batch?.batchNo || null,
      referenceNo: u.batch?.referenceNo || null,
      batchStatus: u.batch?.status || u.batch?.approvalStatus || 'Completed',
      approvalStatus: u.batch?.approvalStatus || '',
      isDraft: Boolean(u.batch?.isDraft),
      cancelledAt: u.batch?.cancelledAt || null,
      deletedAt: u.batch?.deletedAt || null,
      usageStatus: u.status || '',
      uom: u.selectedUom || null,
      inputQty: u.inputQty || null,
      conversionFactorUsed: u.conversionFactorUsed || null,
      requiredQty: Number(u.requiredQty || 0),
      actualUsedQty: Number(u.actualUsedQty || 0),
      unitCost: Number(u.unitCost || 0),
      totalCost: Number(u.totalCost || 0),
      startDate: u.batch?.startDate || u.batch?.startedAt || u.batch?.createdAt || new Date(),
      startedAt: u.batch?.startedAt || null,
      createdAt: u.batch?.createdAt || null,
      completeDate: u.batch?.completeDate || null,
      completedAt: u.batch?.completedAt || null,
      startedBy: u.batch?.startedBy || 'Operator',
      productName: u.batch?.product?.name || 'Manufactured Item',
      rmBatchTaken: u.internalBatchNo || u.supplierBatchNo || null
    }));

    // Fallback: include started/completed production_batch_rm_line entries not yet present in production_batch_rm_usage
    for (const rl of (rmLines || [])) {
      normalizedProdLines.push({
        sourceType: 'rmline',
        sourceId: `rmline-${rl.id}`,
        rmLookup: [rl.raw_material_id],
        batchId: rl.batch_id,
        batchNo: rl.batch_no || null,
        referenceNo: rl.reference_no || null,
        batchStatus: rl.batch_status || rl.approval_status || 'In Progress',
        approvalStatus: rl.approval_status || '',
        isDraft: false,
        cancelledAt: rl.cancelled_at || null,
        deletedAt: rl.deleted_at || null,
        usageStatus: 'ALLOCATED',
        uom: rl.uom || null,
        requiredQty: Number(rl.required_qty || 0),
        actualUsedQty: Number(rl.taken_qty || rl.required_qty || 0),
        unitCost: Number(rl.unit_rate || 0),
        totalCost: Number(rl.total_cost || 0),
        startDate: rl.start_date || rl.started_at || rl.created_at || new Date(),
        startedAt: rl.started_at || null,
        createdAt: rl.created_at || null,
        completeDate: rl.complete_date || null,
        completedAt: rl.completed_at || null,
        startedBy: rl.started_by || 'Operator',
        productName: rl.product_name || 'Manufactured Item',
        rmBatchTaken: 'Floor Allocation'
      });
    }

    // Fallback: include active and completed product-specific RM allocations (product_rms) not yet in usages/rm_line
    const allocCompletedBatchRmSet = new Set();
    for (const pa of (batchProductAllocs || [])) {
      let prmList = [];
      if (Array.isArray(pa.product_rms)) {
        prmList = pa.product_rms;
      } else if (typeof pa.product_rms === 'string') {
        try { prmList = JSON.parse(pa.product_rms || '[]'); } catch (_) { prmList = []; }
      }
      if (!Array.isArray(prmList)) continue;
      for (let idx = 0; idx < prmList.length; idx++) {
        const prm = prmList[idx];
        const prmQty = Number(prm?.takenQty ?? prm?.qty ?? prm?.quantity ?? 0);
        if (prmQty <= 0) continue;
        const firstLot = Array.isArray(prm.allocatedBatches) && prm.allocatedBatches[0]
          ? (prm.allocatedBatches[0].internalBatchNo || prm.allocatedBatches[0].lotNumber)
          : null;

        let matchedRm = null;
        for (const cand of [prm.rmId, prm.rawMaterialId, prm.rmCode, prm.rawMaterialCode, prm.rmName, prm.rawMaterialName]) {
          matchedRm = findRm(cand);
          if (matchedRm) break;
        }
        const canonicalBaseQty = resolveProductRmBaseQty(prm, matchedRm);

        const isDayCompleted = Boolean(pa.day_status && String(pa.day_status).toUpperCase() !== 'IN_PROGRESS');
        if (isDayCompleted && matchedRm && pa.batch_id) {
          allocCompletedBatchRmSet.add(`${pa.batch_id}_${matchedRm.id}`);
        }
        const allocLotCost = Array.isArray(prm.allocatedBatches)
          ? prm.allocatedBatches.reduce((sum, ab) => sum + Number(ab?.allocatedAmount || 0), 0)
          : 0;
        const prmTotalCost = allocLotCost > 0
          ? allocLotCost
          : Number(prm.totalCost || (Number(prm.takenQty ?? prm.qty ?? 0) * Number(prm.unitRate || 0)));

        normalizedProdLines.push({
          sourceType: 'alloc',
          isDayCompleted,
          allocKey: `${pa.id}_${idx}`,
          sourceId: `alloc-${pa.id}-${idx}`,
          rmLookup: [prm.rmId, prm.rawMaterialId, prm.rmCode, prm.rawMaterialCode, prm.rmName, prm.rawMaterialName],
          batchId: pa.batch_id,
          batchNo: pa.batch_no || null,
          referenceNo: pa.reference_no || null,
          batchStatus: pa.batch_status || pa.approval_status || 'In Progress',
          approvalStatus: pa.approval_status || '',
          isDraft: false,
          cancelledAt: pa.cancelled_at || null,
          deletedAt: pa.deleted_at || null,
          usageStatus: isDayCompleted ? 'CONSUMED' : 'ALLOCATED',
          uom: prm.uom || null,
          canonicalBaseQty,
          requiredQty: prmQty,
          actualUsedQty: prmQty,
          unitCost: Number(prm.unitRate || 0),
          totalCost: prmTotalCost,
          startDate: (isDayCompleted ? pa.day_production_date : null) || pa.start_date || pa.started_at || pa.created_at || new Date(),
          startedAt: pa.started_at || null,
          createdAt: pa.created_at || null,
          completeDate: pa.complete_date || null,
          completedAt: pa.completed_at || null,
          startedBy: pa.started_by || 'Operator',
          productName: pa.product_name || 'Manufactured Item',
          rmBatchTaken: firstLot || 'Floor Allocation'
        });
      }
    }

    for (const u of normalizedProdLines) {
      let rm = null;
      for (const candidate of u.rmLookup) {
        rm = findRm(candidate);
        if (rm) break;
      }
      if (!rm) continue;
      if (u.deletedAt) continue;

      const batchKey = `${u.batchId || 'batch'}_${rm.id}`;
      if (u.sourceType === 'alloc') {
        const rowKey = `${u.allocKey}_${rm.id}`;
        if (seenSource3RowSet.has(rowKey)) continue;
        seenSource3RowSet.add(rowKey);
      } else if (u.sourceType === 'usage') {
        // Step-3 allocations are tracked cleanly per-day in production_batch_allocation; skip duplicate Step-3 CONSUMED usage rows when alloc exists
        const isStep3Usage = !rmLineIdSet.has(u.rawUsageId) && !rmLineBatchRmSet.has(batchKey);
        if (isStep3Usage && allocCompletedBatchRmSet.has(batchKey)) continue;
      } else if (u.sourceType === 'rmline') {
        if (step1UsageBatchRmSet.has(batchKey) || seenRmLineBatchRmSet.has(batchKey)) continue;
        seenRmLineBatchRmSet.add(batchKey);
      }

      const target = rmTxMap.get(rm.id);
      const isCancelled = Boolean(
        u.cancelledAt ||
        String(u.batchStatus || '').toLowerCase() === 'cancelled' ||
        String(u.usageStatus || '').toLowerCase() === 'cancelled'
      );
      if (isCancelled) continue;

      const rawBatchStatus = u.batchStatus || u.approvalStatus || 'Completed';
      const statusLower = String(rawBatchStatus).toLowerCase();
      const approvalLower = String(u.approvalStatus || '').toLowerCase();
      const usageStatusUpper = String(u.usageStatus || '').toUpperCase();

      // Completed if status indicates completion, usage is marked CONSUMED, or completion timestamps are set
      const isCompleted = statusLower.includes('complete') ||
                          statusLower.includes('done') ||
                          statusLower.includes('passed') ||
                          statusLower.includes('closed') ||
                          usageStatusUpper === 'CONSUMED' ||
                          Boolean(u.completedAt || u.completeDate);

      // In Progress ONLY if not already completed consuming raw materials
      const isInProgress = !isCompleted && (
        statusLower.includes('progress') ||
        statusLower.includes('running') ||
        statusLower.includes('paused') ||
        statusLower.includes('active') ||
        statusLower.includes('hold')
      );

      // Draft/Planned check must NOT suppress batches whose batch status has moved to In Progress or Completed
      const isNotStarted = !isCompleted && !isInProgress && (
        statusLower === 'draft' ||
        statusLower === 'planned' ||
        statusLower === 'scheduled' ||
        statusLower === 'pending' ||
        approvalLower === 'draft' ||
        Boolean(u.isDraft)
      );

      // Rule: If production batch is draft / planned / not started, do not display WIP/OUT and do not reduce stock.
      if (isNotStarted) continue;

      // Canonicalize quantity to rm.unitId (master Base UOM)
      let qty = Number(u.actualUsedQty || u.requiredQty || 0);
      if (qty <= 0) continue;

      if (u.canonicalBaseQty && Number(u.canonicalBaseQty) > 0) {
        qty = Number(u.canonicalBaseQty);
      } else if (u.sourceType === 'usage') {
        const normReq = normalizeQtyToBaseUom(u.requiredQty, u.uom, rm, u.conversionFactorUsed);
        qty = resolveUsageQtyToBase(qty, {
          selectedUom: u.uom,
          inputQty: u.inputQty,
          conversionFactorUsed: u.conversionFactorUsed
        }, rm, normReq);
      } else if (u.uom && rm.unitId) {
        qty = normalizeQtyToBaseUom(qty, u.uom, rm);
      }

      // The production start date is the definitive date when production started
      const prodStartDate = u.startDate || u.startedAt || u.createdAt || new Date();
      const productionNo = u.referenceNo || u.batchNo || 'Prod Batch';
      const batchNoVal = u.batchNo || productionNo;
      const productName = u.productName || 'Manufactured Item';
      const rmBatchTaken = u.rmBatchTaken || (isInProgress ? 'Floor Allocation' : 'Floor Issue');
      const fallbackRate = rmRateMap.get(rm.id)?.rate || Number(rm.ratePerUnit || 0);
      let rate = fallbackRate;
      let amount = Math.round(qty * rate * 100) / 100;
      if (Number(u.totalCost || 0) > 0 && qty > 0) {
        amount = Math.round(Number(u.totalCost) * 100) / 100;
        rate = Math.round((amount / qty) * 100) / 100;
      } else if (Number(u.unitCost || 0) > 0 && qty > 0) {
        rate = Math.round(Number(u.unitCost) * 100) / 100;
        amount = Math.round(qty * rate * 100) / 100;
      }
      const prodDateStr = new Date(prodStartDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

      if (isInProgress) {
        // While production is running, raw material usage is tracked as Floor WIP (inProgressStock + yellow WIP tx with Production No).
        // It must NOT deduct currentStock or add to completed periodOut / lifetimeOut until Completed.
        const batchStartMs = prodStartDate ? new Date(prodStartDate).getTime() : 0;
        const batchEnd = u.completeDate || u.completedAt || u.cancelledAt || null;
        const batchEndMs = batchEnd ? new Date(batchEnd).getTime() : null;

        let activeInPeriod = false;
        if (!rangeStart && !rangeEnd) {
          activeInPeriod = true;
        } else {
          const startedBeforeEnd = !rangeEnd || (batchStartMs <= rangeEnd.getTime());
          const notEndedBeforeStart = !rangeStart || !batchEndMs || (batchEndMs >= rangeStart.getTime());
          activeInPeriod = startedBeforeEnd && notEndedBeforeStart;
        }

        if (activeInPeriod) {
          target.inProgressStock += qty;
          target.inProgressBatches.push({
            batchId: u.batchId || null,
            productionNo,
            referenceNo: productionNo,
            batchNo: batchNoVal,
            productName,
            qty: Math.round(qty * 1000) / 1000,
            date: prodStartDate,
            status: rawBatchStatus
          });

          const wipTx = {
            id: `${u.sourceId}-wip`,
            rawMaterialId: rm.id,
            rawMaterialCode: rm.code,
            rawMaterialName: rm.name,
            category: rm.category?.name || 'Uncategorised',
            uom: rm.unitId,
            date: prodStartDate,
            productionDate: prodStartDate,
            flow: 'IN_PROGRESS',
            type: 'PROD_WIP',
            typeLabel: 'Production In Progress (WIP)',
            isInProgress: true,
            batchStatus: 'IN_PROGRESS',
            rawBatchStatus,
            quantity: qty,
            rate,
            amount,
            referenceNo: productionNo,
            productionNo,
            batchNo: batchNoVal,
            productionBatchId: u.batchId || null,
            batchId: u.batchId || null,
            poReferenceNo: null,
            poId: null,
            grnId: null,
            batchNumber: rmBatchTaken,
            partyName: `In Progress: ${productName}`,
            productionDateStr: prodDateStr,
            user: u.startedBy || 'Operator',
            labStatus: 'WIP_RUNNING',
            isLabRejected: false,
            notes: `In Progress | Production No: ${productionNo} | Product: ${productName}`,
            compositeComment: `Production No: ${productionNo}${batchNoVal && batchNoVal !== productionNo ? ` | Batch: ${batchNoVal}` : ''} | Date: ${prodDateStr} | RM Lot: ${rmBatchTaken} | Product: ${productName} | Qty: ${qty} ${rm.unitId || ''} | Status: In Progress`
          };

          target.transactions.push(wipTx);
          allTransactions.push(wipTx);
        }

        // Crucial: continue here so running batches do NOT create completed OUT transactions or add to lifetimeOut / periodOut!
        continue;
      }

      // Rule: OUT is displayed ONLY once production consumption is completed!
      if (!isCompleted) continue;

      const date = prodStartDate;
      const isPeriod = inRange(date);
      const isAfter = isAfterRange(date);
      const batchRef = productionNo;

      target.lifetimeOut += qty;

      const tx = {
        id: u.sourceId,
        rawMaterialId: rm.id,
        rawMaterialCode: rm.code,
        rawMaterialName: rm.name,
        category: rm.category?.name || 'Uncategorised',
        uom: rm.unitId,
        date, // Strictly the Production Start Date
        productionDate: date,
        flow: 'OUT',
        type: 'PROD_USAGE',
        typeLabel: 'Production Consumption',
        isInProgress: false,
        batchStatus: 'COMPLETED',
        rawBatchStatus,
        quantity: qty,
        rate,
        amount,
        referenceNo: batchRef,
        productionNo,
        batchNo: batchNoVal,
        productionBatchId: u.batchId || null,
        batchId: u.batchId || null,
        poReferenceNo: null,
        poId: null,
        grnId: null,
        batchNumber: rmBatchTaken,
        partyName: `Production: ${productName}`,
        productionDateStr: prodDateStr,
        user: u.startedBy || 'Operator',
        labStatus: 'QC_PASSED',
        isLabRejected: false,
        notes: `Production Date: ${prodDateStr} | Product: ${productName} (Completed Production No: ${productionNo})`,
        compositeComment: `Production Date: ${prodDateStr} | Production No: ${productionNo}${batchNoVal && batchNoVal !== productionNo ? ` | Batch: ${batchNoVal}` : ''} | Taken From RM Lot: ${rmBatchTaken} | Product: ${productName} | Qty: ${qty} ${rm.unitId || ''} | Rate: ₹${rate.toFixed(2)} | Amount: ₹${amount.toFixed(2)} | Status: Completed`
      };

      if (!target.lastOut || new Date(date) > new Date(target.lastOut.date)) {
        target.lastOut = { date, ref: batchRef, productionNo, qty, party: productName, batchId: u.batchId || null, isInProgress: false };
      }

      if (isPeriod) {
        target.periodOut += qty;
        target.transactions.push(tx);
        allTransactions.push(tx);
      } else if (isAfter) {
        target.postPeriodOut += qty;
      }
    }

    // 4. Process RM Stock Adjustments (ADDITION = IN, SUBTRACTION = OUT)
    for (const adj of adjustments) {
      // Prevent double counting of invoice sales: if the adjustment was auto-generated during invoice dispatch,
      // it is processed with full customer & invoice context under resaleItems below.
      const adjNotes = String(adj.notes || '').toLowerCase();
      if (adjNotes.includes('sold / dispatched in') || adjNotes.includes('sold/dispatched in')) {
        continue;
      }

      const rm = findRm(adj.rawMaterialId);
      if (!rm) continue;

      const target = rmTxMap.get(rm.id);
      const date = adj.createdAt;
      const qty = Number(adj.quantity || 0);
      const isPeriod = inRange(date);
      const isAfter = isAfterRange(date);
      const isAdd = adj.type === 'ADDITION' || adj.type === 'ADD';
      const absQty = Math.abs(qty);
      const adjRef = `ADJ-${adj.id.slice(-6).toUpperCase()}`;
      const userName = adj.user?.name || 'Supervisor';
      const adjRate = rmRateMap.get(rm.id)?.rate || Number(rm.ratePerUnit || 0);
      const adjAmount = Math.round(absQty * adjRate * 100) / 100;

      if (isAdd) {
        target.lifetimeIn += absQty;
        const tx = {
          id: `adj-${adj.id}`,
          rawMaterialId: rm.id,
          rawMaterialCode: rm.code,
          rawMaterialName: rm.name,
          category: rm.category?.name || 'Uncategorised',
          uom: rm.unitId,
          date,
          flow: 'IN',
          type: 'ADJUSTMENT_ADD',
          typeLabel: 'Stock Adjustment (+)',
          quantity: absQty,
          rate: adjRate,
          amount: adjAmount,
          referenceNo: adjRef,
          poReferenceNo: null,
          poId: null,
          grnId: null,
          batchNumber: 'Manual Correction',
          partyName: `Adjustment: ${adj.notes || 'Addition'}`,
          user: userName,
          notes: adj.notes || 'Inventory Audit Correction'
        };

        if (!target.lastIn || new Date(date) > new Date(target.lastIn.date)) {
          target.lastIn = { date, ref: adjRef, qty: absQty, party: 'Adjustment (+)' };
        }

        if (isPeriod) {
          target.periodIn += absQty;
          target.transactions.push(tx);
          allTransactions.push(tx);
        } else if (isAfter) {
          target.postPeriodIn += absQty;
        }
      } else {
        target.lifetimeOut += absQty;
        const tx = {
          id: `adj-${adj.id}`,
          rawMaterialId: rm.id,
          rawMaterialCode: rm.code,
          rawMaterialName: rm.name,
          category: rm.category?.name || 'Uncategorised',
          uom: rm.unitId,
          date,
          flow: 'OUT',
          type: 'ADJUSTMENT_SUB',
          typeLabel: 'Stock Adjustment (-)',
          quantity: absQty,
          rate: adjRate,
          amount: adjAmount,
          referenceNo: adjRef,
          poReferenceNo: null,
          poId: null,
          grnId: null,
          batchNumber: 'Manual Correction',
          partyName: `Adjustment: ${adj.notes || 'Deduction'}`,
          user: userName,
          notes: adj.notes || 'Inventory Audit Correction'
        };

        if (!target.lastOut || new Date(date) > new Date(target.lastOut.date)) {
          target.lastOut = { date, ref: adjRef, qty: absQty, party: 'Adjustment (-)' };
        }

        if (isPeriod) {
          target.periodOut += absQty;
          target.transactions.push(tx);
          allTransactions.push(tx);
        } else if (isAfter) {
          target.postPeriodOut += absQty;
        }
      }
    }

    // 5. Process RM Waste (OUT)
    for (const item of wasteItems) {
      const rm = findRm(item.rawMaterialId);
      if (!rm) continue;

      const target = rmTxMap.get(rm.id);
      const date = item.waste?.date || item.createdAt;
      const qty = Number(item.quantity || 0);
      const isPeriod = inRange(date);
      const isAfter = isAfterRange(date);
      const wasteRef = item.waste?.referenceNo || 'WASTE';
      const reason = item.remarks || item.waste?.note || 'Scrap / Expired Loss';

      target.lifetimeOut += qty;

      const tx = {
        id: `waste-${item.id}`,
        rawMaterialId: rm.id,
        rawMaterialCode: rm.code,
        rawMaterialName: rm.name,
        category: rm.category?.name || 'Uncategorised',
        uom: rm.unitId,
        date,
        flow: 'OUT',
        type: 'WASTE',
        typeLabel: 'RM Scrap / Wastage',
        quantity: qty,
        referenceNo: wasteRef,
        poReferenceNo: null,
        poId: null,
        grnId: null,
        batchNumber: item.batchNumber || '—',
        partyName: `Wastage: ${reason}`,
        user: item.waste?.responsibleUser?.name || 'Store Staff',
        notes: reason
      };

      if (!target.lastOut || new Date(date) > new Date(target.lastOut.date)) {
        target.lastOut = { date, ref: wasteRef, qty, party: `Waste: ${reason}` };
      }

      if (isPeriod) {
        target.periodOut += qty;
        target.transactions.push(tx);
        allTransactions.push(tx);
      } else if (isAfter) {
        target.postPeriodOut += qty;
      }
    }

    // 6. Process Resale / Sales Dispatches (OUT)
    // CRITICAL BUSINESS RULE:
    // Raw material resale must ONLY be counted as stock OUT when the Sale Order or Quotation
    // has been converted into an INVOICE (Tax Invoice / POS / Invoice).
    // Standalone quotations and unconverted sales orders must NEVER form RM stock out!
    for (const item of resaleItems) {
      const order = item.order;
      if (!order) continue;

      const orderType = String(order.type || '').trim().toLowerCase();
      const orderStatus = String(order.status || '').trim().toLowerCase();

      // Only count as RM stock OUT if it is an actual Invoice / Tax Invoice / POS (and not cancelled/draft)
      const isActualInvoice = ['invoice', 'tax invoice', 'pos', 'tax_invoice'].includes(orderType);
      if (!isActualInvoice || orderStatus === 'cancelled' || orderStatus === 'draft') {
        continue;
      }

      const rm = findRm(item.rawMaterialId);
      if (!rm) continue;

      const target = rmTxMap.get(rm.id);
      const date = item.order?.createdAt || new Date();
      const qty = Number(item.quantity || 0);
      const isPeriod = inRange(date);
      const isAfter = isAfterRange(date);
      const docNo = item.order?.docNo || item.order?.referenceNo || 'INV';
      const customerName = item.order?.customer?.name || 'Customer Dispatch';

      target.lifetimeOut += qty;

      const tx = {
        id: `resale-${item.id}`,
        rawMaterialId: rm.id,
        rawMaterialCode: rm.code,
        rawMaterialName: rm.name,
        category: rm.category?.name || 'Uncategorised',
        uom: rm.unitId,
        date,
        flow: 'OUT',
        type: 'RESALE',
        typeLabel: 'Direct Resale / Invoice Dispatch',
        quantity: qty,
        referenceNo: docNo,
        orderId: item.orderId || null,
        poReferenceNo: null,
        poId: null,
        grnId: null,
        batchNumber: item.batchNo || 'Direct Stock',
        partyName: `Customer: ${customerName}`,
        user: 'Sales Team',
        notes: `Document: ${docNo} (${item.order?.status || 'Invoiced'})`
      };

      if (!target.lastOut || new Date(date) > new Date(target.lastOut.date)) {
        target.lastOut = { date, ref: docNo, qty, party: customerName, orderId: item.orderId };
      }

      if (isPeriod) {
        target.periodOut += qty;
        target.transactions.push(tx);
        allTransactions.push(tx);
      } else if (isAfter) {
        target.postPeriodOut += qty;
      }
    }

    // 7. Process Purchase Returns (OUT)
    for (const ret of returns) {
      const targetPo = pos.find(p => p.id === ret.poId);
      let matchedRm = null;
      if (targetPo) {
        if (targetPo.rmId) matchedRm = findRm(targetPo.rmId);
        else if (Array.isArray(targetPo.items) && targetPo.items[0]) {
          matchedRm = findRm(targetPo.items[0].id) || findRm(targetPo.items[0].rmId) || findRm(targetPo.items[0].name);
        }
      }
      if (!matchedRm) continue;

      const target = rmTxMap.get(matchedRm.id);
      const date = ret.returnDate || ret.createdAt;
      const qty = Number(ret.returnQty || 0);
      const isPeriod = inRange(date);
      const isAfter = isAfterRange(date);
      const retRef = ret.referenceNo || 'RETURN';
      const supplierName = ret.po?.supplier?.name || 'Supplier Return';

      const isLabRejected = String(ret.returnReason || '').toUpperCase().includes('LAB') ||
                            String(ret.initiatedBy || '').toUpperCase().includes('LAB');
      if (isLabRejected) {
        target.labRejectedQty += qty;
        target.labRejectedCount += 1;
      }

      target.lifetimeOut += qty;

      const specificRetRate = ret.poId
        ? (rmPoRateByPoMap.get(`${ret.poId}_${matchedRm.id}`) || rmPoRateByPoMap.get(ret.poId))
        : null;
      const rate = specificRetRate ? specificRetRate.rate : (rmRateMap.get(matchedRm.id)?.rate || Number(matchedRm.ratePerUnit || 0));
      const amount = Math.round(qty * rate * 100) / 100;

      const tx = {
        id: `ret-${ret.id}`,
        rawMaterialId: matchedRm.id,
        rawMaterialCode: matchedRm.code,
        rawMaterialName: matchedRm.name,
        category: matchedRm.category?.name || 'Uncategorised',
        uom: matchedRm.unitId,
        date,
        flow: 'OUT',
        type: 'RETURN',
        typeLabel: isLabRejected ? 'Purchase Return (Lab Rejected)' : 'Purchase Return to Vendor',
        quantity: qty,
        rate,
        amount,
        referenceNo: retRef,
        poReferenceNo: ret.po?.referenceNo || '—',
        poId: ret.poId || null,
        grnId: ret.grnId || null,
        batchNumber: 'Vendor Return',
        partyName: `Return: ${supplierName}`,
        user: ret.creator?.name || 'Purchase Staff',
        labStatus: isLabRejected ? 'LAB_REJECTED' : 'VENDOR_RETURN',
        isLabRejected,
        rejectedQty: isLabRejected ? qty : 0,
        rejectionReason: ret.reasonDescription || ret.returnReason || 'Vendor Return',
        notes: ret.returnReason || 'Defective / Rejected return',
        compositeComment: `Return Ref: ${retRef} | PO: ${ret.po?.referenceNo || 'N/A'} | Vendor: ${supplierName} | Qty: ${qty} ${matchedRm.unitId || ''} | Rate: ₹${rate.toFixed(2)} | Amount: ₹${amount.toFixed(2)} | Reason: ${ret.returnReason || 'Vendor Return'}`
      };

      if (!target.lastOut || new Date(date) > new Date(target.lastOut.date)) {
        target.lastOut = { date, ref: retRef, qty, party: supplierName, poId: ret.poId, isLabRejected };
      }

      if (isPeriod) {
        target.periodOut += qty;
        target.transactions.push(tx);
        allTransactions.push(tx);
      } else if (isAfter) {
        target.postPeriodOut += qty;
      }
    }

    // Sort all transactions newest to oldest
    allTransactions.sort((a, b) => new Date(b.date) - new Date(a.date));

    // Construct final material records with period-specific stock balances
    let totalStockValuation = 0;
    let totalValuationWithoutTax = 0;
    let totalTaxAmount = 0;
    let totalCurrentStock = 0;
    let totalInProgressStock = 0;
    let totalAvailableStock = 0;
    let totalPeriodIn = 0;
    let totalPeriodOut = 0;
    let totalLabRejectedQty = 0;
    let totalLabRejectedCount = 0;
    let activeMovementCount = 0;

    const isPeriodFiltered = Boolean(period && period !== 'all');
    const isHistorical = Boolean(rangeEnd && rangeEnd.getTime() < now.getTime());

    const materials = rms.map(rm => {
      const txData = rmTxMap.get(rm.id) || {
        periodIn: 0,
        periodOut: 0,
        postPeriodIn: 0,
        postPeriodOut: 0,
        lifetimeIn: 0,
        lifetimeOut: 0,
        inProgressStock: 0,
        inProgressBatches: [],
        labRejectedQty: 0,
        labRejectedCount: 0,
        transactions: [],
        lastIn: null,
        lastOut: null
      };

      txData.transactions.sort((a, b) => new Date(b.date) - new Date(a.date));

      const liveStock = Number(rm.currentStock || 0);
      const periodIn = Math.round(txData.periodIn * 1000) / 1000;
      const periodOut = Math.round(txData.periodOut * 1000) / 1000;
      const hasMovementInPeriod = (periodIn > 0 || periodOut > 0 || (txData.inProgressStock || 0) > 0);

      // Period Stock Balance:
      // When reviewing lifetime ('all'), curStock reflects physical warehouse stock:
      // Reconciled from total inward receipts minus all completed outward deductions (adjustments, production, waste, returns)
      let curStock = liveStock;
      if (txData.lifetimeIn > 0 || txData.lifetimeOut > 0) {
        const netMovementStock = Math.max(0, Math.round(((Number(rm.openingStock || 0) + txData.lifetimeIn) - txData.lifetimeOut) * 1000) / 1000);
        curStock = netMovementStock;
      }
      if (isPeriodFiltered) {
        curStock = Math.max(0, Math.round((periodIn - periodOut) * 1000) / 1000);
      } else if (isHistorical) {
        curStock = Math.max(0, Math.round((curStock - txData.postPeriodIn + txData.postPeriodOut) * 1000) / 1000);
      }

      const alert = Number(rm.alertLevel || 0);
      const poRateInfo = rmRateMap.get(rm.id);
      const poLines = rmPoLinesMap.get(rm.id) || [];
      const hasPo = Boolean((poRateInfo && (poRateInfo.rateWithTax > 0 || poRateInfo.rateWithoutTax > 0)) || poLines.length > 0);

      // Real-time stock valuation strictly from live PO order lots (FIFO across contributing POs)
      // plus full PO history list (allPurchaseOrders) including completely consumed/used POs
      let remainingStock = curStock;
      let valueWithoutTax = 0;
      let taxValue = 0;
      let valueWithTax = 0;
      const contributingPOs = [];
      const allPurchaseOrders = [];

      for (const line of poLines) {
        const allocQty = remainingStock > 0 ? Math.min(remainingStock, line.qty) : 0;
        const fraction = line.qty > 0 ? (allocQty / line.qty) : 1;
        const sub = allocQty > 0 ? line.subtotal * fraction : 0;
        const tax = allocQty > 0 ? line.tax * fraction : 0;
        const tot = allocQty > 0 ? line.totalWithTax * fraction : 0;

        if (allocQty > 0) {
          valueWithoutTax += sub;
          taxValue += tax;
          valueWithTax += tot;
        }

        const lotEntry = {
          poRef: line.poRef,
          poId: line.poId,
          poDate: line.poDate,
          supplierName: line.supplierName,
          allocatedQty: Math.round(allocQty * 1000) / 1000,
          usedQty: 0,
          lineQty: Math.round(line.qty * 1000) / 1000,
          unitPrice: line.unitPrice,
          unitPriceWithGst: line.unitPriceWithGst,
          gstPercentage: line.gstPercentage,
          gstApplicable: line.gstApplicable,
          subtotal: Math.round(sub * 100) / 100,
          tax: Math.round(tax * 100) / 100,
          totalWithTax: Math.round(tot * 100) / 100,
          lineSubtotal: Math.round(line.subtotal * 100) / 100,
          lineTax: Math.round(line.tax * 100) / 100,
          lineTotalWithTax: Math.round(line.totalWithTax * 100) / 100,
          isFullyConsumed: allocQty <= 0,
        };

        allPurchaseOrders.push(lotEntry);
        if (allocQty > 0) {
          contributingPOs.push(lotEntry);
        }
        remainingStock = Math.max(0, remainingStock - allocQty);
      }

      // FIFO stamp consumed/out quantity per PO lot from oldest PO to newest PO
      let remOutForLots = isPeriodFiltered ? periodOut : Math.round(txData.lifetimeOut * 1000) / 1000;
      for (let i = allPurchaseOrders.length - 1; i >= 0; i -= 1) {
        if (remOutForLots <= 0) break;
        const lot = allPurchaseOrders[i];
        const shortfall = Math.max(0, Math.round((lot.lineQty - lot.allocatedQty) * 1000) / 1000);
        if (shortfall <= 0) continue;
        const used = Math.min(shortfall, remOutForLots);
        lot.usedQty = Math.round(used * 1000) / 1000;
        remOutForLots = Math.max(0, Math.round((remOutForLots - used) * 1000) / 1000);
      }

      // If stock exceeds PO history (e.g. initial inventory or opening stock), value remainder using earliest known PO or master rate
      if (remainingStock > 0) {
        if (poLines.length > 0) {
          const fallbackLine = poLines[poLines.length - 1];
          const sub = remainingStock * fallbackLine.unitPrice;
          const tax = fallbackLine.gstApplicable ? (sub * (fallbackLine.gstPercentage / 100)) : 0;
          valueWithoutTax += sub;
          taxValue += tax;
          valueWithTax += (sub + tax);
          const estEntry = {
            poRef: fallbackLine.poRef + ' (Est)',
            poId: fallbackLine.poId,
            poDate: fallbackLine.poDate,
            supplierName: fallbackLine.supplierName,
            allocatedQty: Math.round(remainingStock * 1000) / 1000,
            usedQty: 0,
            lineQty: fallbackLine.qty,
            unitPrice: fallbackLine.unitPrice,
            unitPriceWithGst: fallbackLine.unitPriceWithGst,
            gstPercentage: fallbackLine.gstPercentage,
            gstApplicable: fallbackLine.gstApplicable,
            subtotal: Math.round(sub * 100) / 100,
            tax: Math.round(tax * 100) / 100,
            totalWithTax: Math.round((sub + tax) * 100) / 100,
            lineSubtotal: Math.round(sub * 100) / 100,
            lineTax: Math.round(tax * 100) / 100,
            lineTotalWithTax: Math.round((sub + tax) * 100) / 100,
            isFullyConsumed: false,
          };
          contributingPOs.push(estEntry);
          allPurchaseOrders.push(estEntry);
        } else if (Number(rm.ratePerUnit || 0) > 0) {
          const unitPrice = Number(rm.ratePerUnit || 0);
          const sub = remainingStock * unitPrice;
          valueWithoutTax += sub;
          valueWithTax += sub;
          const stdEntry = {
            poRef: 'Master Standard Rate',
            poId: null,
            poDate: rm.createdAt,
            supplierName: 'Standard Cost',
            allocatedQty: Math.round(remainingStock * 1000) / 1000,
            usedQty: 0,
            lineQty: remainingStock,
            unitPrice: unitPrice,
            unitPriceWithGst: unitPrice,
            gstPercentage: 0,
            gstApplicable: false,
            subtotal: Math.round(sub * 100) / 100,
            tax: 0,
            totalWithTax: Math.round(sub * 100) / 100,
            lineSubtotal: Math.round(sub * 100) / 100,
            lineTax: 0,
            lineTotalWithTax: Math.round(sub * 100) / 100,
            isFullyConsumed: false,
          };
          contributingPOs.push(stdEntry);
          allPurchaseOrders.push(stdEntry);
        }
      }

      valueWithoutTax = Math.round(valueWithoutTax * 100) / 100;
      taxValue = Math.round(taxValue * 100) / 100;
      valueWithTax = Math.round(valueWithTax * 100) / 100;
      const valuation = valueWithTax; // Default valuation is with tax

      // Effective unit rate
      const rateWithoutTax = curStock > 0 && valueWithoutTax > 0 ? (valueWithoutTax / curStock) : (poRateInfo?.rateWithoutTax || Number(rm.ratePerUnit || 0));
      const rateWithTax = curStock > 0 && valueWithTax > 0 ? (valueWithTax / curStock) : (poRateInfo?.rateWithTax || Number(rm.ratePerUnit || 0));
      const gstPercentage = poRateInfo?.gstPercentage || 0;
      const gstApplicable = poRateInfo?.gstApplicable || false;

      const inProgressStock = Math.round((txData.inProgressStock || 0) * 1000) / 1000;
      const inProgressBatches = Array.isArray(txData.inProgressBatches) ? txData.inProgressBatches : [];
      const availableStock = Math.max(0, Math.round((curStock - inProgressStock) * 1000) / 1000);
      const labRejectedQty = Math.round((txData.labRejectedQty || 0) * 1000) / 1000;
      const hasLabRejection = (txData.labRejectedCount || 0) > 0;
      const labStatus = hasLabRejection ? 'LAB_REJECTED' : 'QC_PASSED';

      // Breakdown for Valuation Popup: Total Purchased, Consumed (FIFO), and Available (Excl. Tax + Tax = Total)
      const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
      const inQtyRef = isPeriodFiltered ? periodIn : Math.round(txData.lifetimeIn * 1000) / 1000;
      const periodScopedPoLines = isPeriodFiltered
        ? poLines.filter((l) => inRange(l.poDate))
        : poLines;
      const activePurchaseLines = periodScopedPoLines.length > 0 ? periodScopedPoLines : (!isPeriodFiltered ? poLines : []);

      let purchaseQty = 0;
      let purchaseWithoutTax = 0;
      let purchaseTax = 0;
      let purchaseTotalWithTax = 0;
      if (activePurchaseLines.length > 0) {
        for (const l of activePurchaseLines) {
          purchaseQty += Number(l.qty || 0);
          purchaseWithoutTax += Number(l.subtotal || 0);
          purchaseTax += Number(l.tax || 0);
          purchaseTotalWithTax += Number(l.totalWithTax || 0);
        }
      } else if (inQtyRef > 0 && (rateWithoutTax > 0 || rateWithTax > 0)) {
        purchaseQty = inQtyRef;
        purchaseWithoutTax = inQtyRef * rateWithoutTax;
        purchaseTotalWithTax = inQtyRef * rateWithTax;
        purchaseTax = Math.max(0, purchaseTotalWithTax - purchaseWithoutTax);
      } else {
        purchaseQty = inQtyRef;
      }
      purchaseQty = Math.round(purchaseQty * 1000) / 1000;
      purchaseWithoutTax = round2(purchaseWithoutTax);
      purchaseTax = round2(purchaseTax);
      purchaseTotalWithTax = round2(purchaseWithoutTax + purchaseTax);

      const consumedQty = isPeriodFiltered ? periodOut : Math.round(txData.lifetimeOut * 1000) / 1000;
      let consumedWithoutTax = 0;
      let consumedTax = 0;
      if (consumedQty > 0) {
        let remConsumed = consumedQty;
        const fifoOldestFirst = [...poLines].reverse();
        for (const l of fifoOldestFirst) {
          if (remConsumed <= 0) break;
          const take = Math.min(remConsumed, Number(l.qty || 0));
          const frac = l.qty > 0 ? (take / l.qty) : 1;
          consumedWithoutTax += Number(l.subtotal || 0) * frac;
          consumedTax += Number(l.tax || 0) * frac;
          remConsumed -= take;
        }
        if (remConsumed > 0) {
          const fallbackUnitExcl = fifoOldestFirst[0]?.unitPrice || rateWithoutTax || Number(rm.ratePerUnit || 0);
          const fallbackUnitIncl = fifoOldestFirst[0]?.unitPriceWithGst || rateWithTax || fallbackUnitExcl;
          const sub = remConsumed * fallbackUnitExcl;
          const tot = remConsumed * fallbackUnitIncl;
          consumedWithoutTax += sub;
          consumedTax += Math.max(0, tot - sub);
        }
      }
      consumedWithoutTax = round2(consumedWithoutTax);
      consumedTax = round2(consumedTax);
      const consumedTotalWithTax = round2(consumedWithoutTax + consumedTax);

      const availRatio = curStock > 0 ? Math.min(1, availableStock / curStock) : 0;
      const availExcl = round2(valueWithoutTax * availRatio);
      const availTotal = round2(valueWithTax * availRatio);
      const availTax = round2(Math.max(0, availTotal - availExcl));
      const wipExcl = round2(Math.max(0, valueWithoutTax - availExcl));
      const wipTotal = round2(Math.max(0, valueWithTax - availTotal));
      const wipTax = round2(Math.max(0, wipTotal - wipExcl));

      const valuationBreakdown = {
        purchased: {
          qty: purchaseQty,
          withoutTax: purchaseWithoutTax,
          tax: purchaseTax,
          total: purchaseTotalWithTax,
        },
        consumed: {
          qty: consumedQty,
          withoutTax: consumedWithoutTax,
          tax: consumedTax,
          total: consumedTotalWithTax,
        },
        available: {
          qty: availableStock,
          withoutTax: availExcl,
          tax: availTax,
          total: availTotal,
        },
        closing: {
          qty: curStock,
          withoutTax: valueWithoutTax,
          tax: taxValue,
          total: valueWithTax,
        },
        wip: {
          qty: inProgressStock,
          withoutTax: wipExcl,
          tax: wipTax,
          total: wipTotal,
        },
      };

      // Only accumulate totals for materials active in the selected timeframe when filtered
      if (!isPeriodFiltered || hasMovementInPeriod) {
        totalCurrentStock += curStock;
        totalInProgressStock += inProgressStock;
        totalAvailableStock += availableStock;
        totalStockValuation += valueWithTax;
        totalValuationWithoutTax += valueWithoutTax;
        totalTaxAmount += taxValue;
      }
      totalPeriodIn += txData.periodIn;
      totalPeriodOut += txData.periodOut;
      totalLabRejectedQty += labRejectedQty;
      totalLabRejectedCount += (txData.labRejectedCount || 0);

      if (hasMovementInPeriod) {
        activeMovementCount++;
      }

      const status = curStock <= 0 ? 'OUT_OF_STOCK' : (curStock <= alert ? 'LOW_STOCK' : 'OPTIMAL');

      return {
        id: rm.id,
        code: rm.code,
        name: rm.name,
        category: rm.category?.name || 'Uncategorised',
        categoryId: rm.categoryId,
        uom: rm.unitId,
        createdAt: rm.createdAt,
        hasAlternateUom: Boolean(rm.hasAlternateUom),
        alternateUom: rm.alternateUom || null,
        conversionFactor: Number(rm.conversionFactor || 1),
        consumptionUnit: rm.consumptionUnit || null,
        baseUomQty: Number(rm.baseUomQty || 1),
        alternateUomQty: Number(rm.alternateUomQty || 1),
        currentStock: curStock,
        liveStock,
        isHistorical,
        inProgressStock,
        inProgressBatches,
        availableStock,
        labRejectedQty,
        hasLabRejection,
        labStatus,
        alertLevel: alert,
        ratePerUnit: Math.round(rateWithTax * 100) / 100,
        baseRate: Math.round(rateWithoutTax * 100) / 100,
        rateWithoutTax: Math.round(rateWithoutTax * 100) / 100,
        rateWithTax: Math.round(rateWithTax * 100) / 100,
        gstPercentage,
        gstApplicable,
        valuation: valueWithTax,
        valueWithoutTax,
        valueWithTax,
        taxValue,
        contributingPOs,
        allPurchaseOrders,
        valuationBreakdown,
        status,
        hasPo,
        poReferenceNo: hasPo ? poRateInfo?.poRef : null,
        latestPoId: hasPo ? poRateInfo?.poId : null,
        poDate: hasPo ? poRateInfo?.poDate : null,
        poLineQty: poRateInfo?.poLineQty || null,
        poLineSubtotal: poRateInfo?.poLineSubtotal || null,
        poLineTotalWithTax: poRateInfo?.poLineTotalWithTax || null,
        masterStandardRate: Number(rm.ratePerUnit || 0),
        periodInQty: periodIn,
        periodOutQty: periodOut,
        netMovement: Math.round((periodIn - periodOut) * 1000) / 1000,
        lifetimeIn: Math.round(txData.lifetimeIn * 1000) / 1000,
        lifetimeOut: Math.round(txData.lifetimeOut * 1000) / 1000,
        transactionCount: txData.transactions.length,
        transactions: txData.transactions,
        lastIn: txData.lastIn,
        lastOut: txData.lastOut
      };
    });

    const returnedMaterials = isPeriodFiltered
      ? materials.filter(m => (m.periodInQty > 0 || m.periodOutQty > 0 || m.inProgressStock > 0))
      : materials;

    return {
      period,
      periodLabel,
      periodDateRange,
      isHistorical,
      isPeriodFiltered,
      startDate: rangeStart,
      endDate: rangeEnd,
      summary: {
        totalMaterials: returnedMaterials.length,
        totalCurrentStock: Math.round(totalCurrentStock * 100) / 100,
        totalInProgressStock: Math.round(totalInProgressStock * 100) / 100,
        totalAvailableStock: Math.round(totalAvailableStock * 100) / 100,
        totalPeriodIn: Math.round(totalPeriodIn * 100) / 100,
        totalPeriodOut: Math.round(totalPeriodOut * 100) / 100,
        totalLabRejectedQty: Math.round(totalLabRejectedQty * 100) / 100,
        totalLabRejectedCount,
        netMovement: Math.round((totalPeriodIn - totalPeriodOut) * 100) / 100,
        totalValuation: Math.round(totalStockValuation * 100) / 100,
        totalValuationWithTax: Math.round(totalStockValuation * 100) / 100,
        totalValuationWithoutTax: Math.round(totalValuationWithoutTax * 100) / 100,
        totalTaxAmount: Math.round(totalTaxAmount * 100) / 100,
        activeMovementCount,
        periodLabel,
        periodDateRange,
        isHistorical,
        isPeriodFiltered
      },
      materials: returnedMaterials,
      allTransactions
    };
}

exports.computeRmStockCore = computeRmStockCore;

exports.getRmInOutStock = async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const result = await computeRmStockCore(req.query || {});
    res.json({
      success: true,
      ...result
    });
  } catch (error) {
    next(error);
  }
};

