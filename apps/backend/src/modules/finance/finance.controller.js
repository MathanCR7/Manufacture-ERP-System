const fs = require('fs');
const path = require('path');
const prisma = require('../../database/prisma');
const notificationService = require('../notifications/notifications.service');
const expenseStorage = require('../../utils/expenseFileStorage');
const paymentStorage = require('../../utils/paymentFileStorage');
const { compactNormalize, filterAndRankFuzzy } = require('../../utils/smartFuzzyMatch');

const parseFloatOrDefault = (val, fallback = 0) => {
  if (val === undefined || val === null || val === '') return fallback;
  const num = parseFloat(val);
  return Number.isFinite(num) ? num : fallback;
};

const pickDefinedField = (source, fallback, key) => {
  if (source && source[key] !== undefined) return source[key];
  if (fallback && fallback[key] !== undefined) return fallback[key];
  return undefined;
};

const resolveExpensePaymentImage = (rawImage, existingImage, expenseNumber, uniqueKey) => {
  if (rawImage === undefined) return existingImage || null;
  if (!rawImage || typeof rawImage !== 'string' || !rawImage.trim()) {
    if (existingImage) {
      paymentStorage.deletePaymentImageFromDisk(existingImage);
    }
    return null;
  }
  const trimmed = rawImage.trim();
  if (trimmed.startsWith('data:')) {
    return paymentStorage.savePaymentImageToDisk(trimmed, expenseNumber || 'EXP', existingImage || null, uniqueKey);
  }
  return trimmed;
};

const buildExpenseChargesAndPayment = (source, { fallback = {}, existing = null, expenseNumber = 'EXP', totalAmount = 0, uniqueKey = null } = {}) => {
  const get = (key) => pickDefinedField(source, fallback, key);
  const resolvedStatus = get('paymentStatus') ?? existing?.paymentStatus ?? 'PAID';
  const resolvedMode = get('paymentMode') ?? existing?.paymentMode ?? 'CASH';
  const rawPaid = get('paidAmount');
  const resolvedPaid = rawPaid !== undefined
    ? parseFloatOrDefault(rawPaid, resolvedStatus === 'PAID' ? totalAmount : 0)
    : (existing ? parseFloatOrDefault(existing.paidAmount, 0) : (resolvedStatus === 'PAID' ? totalAmount : 0));

  const rawRef = get('paymentRef');
  const rawNotes = get('paymentNotes');
  const rawOtherLabel = get('otherChargesLabel');

  return {
    paymentMode: resolvedMode || 'CASH',
    paymentStatus: resolvedStatus || 'PAID',
    paidAmount: resolvedPaid,
    paymentRef: rawRef !== undefined ? (rawRef ? String(rawRef).trim() : null) : (existing?.paymentRef ?? null),
    paymentImage: resolveExpensePaymentImage(get('paymentImage'), existing?.paymentImage || null, expenseNumber, uniqueKey),
    paymentNotes: rawNotes !== undefined ? (rawNotes ? String(rawNotes).trim() : null) : (existing?.paymentNotes ?? null),
    shippingAmount: parseFloatOrDefault(get('shippingAmount'), existing ? parseFloatOrDefault(existing.shippingAmount, 0) : 0),
    shippingGstApplicable: get('shippingGstApplicable') !== undefined ? Boolean(get('shippingGstApplicable')) : Boolean(existing?.shippingGstApplicable),
    shippingGstRate: parseFloatOrDefault(get('shippingGstRate'), existing?.shippingGstRate != null ? parseFloatOrDefault(existing.shippingGstRate, 18) : 18),
    packingAmount: parseFloatOrDefault(get('packingAmount'), existing ? parseFloatOrDefault(existing.packingAmount, 0) : 0),
    packingGstApplicable: get('packingGstApplicable') !== undefined ? Boolean(get('packingGstApplicable')) : Boolean(existing?.packingGstApplicable),
    packingGstRate: parseFloatOrDefault(get('packingGstRate'), existing?.packingGstRate != null ? parseFloatOrDefault(existing.packingGstRate, 18) : 18),
    loadingAmount: parseFloatOrDefault(get('loadingAmount'), existing ? parseFloatOrDefault(existing.loadingAmount, 0) : 0),
    loadingGstApplicable: get('loadingGstApplicable') !== undefined ? Boolean(get('loadingGstApplicable')) : Boolean(existing?.loadingGstApplicable),
    loadingGstRate: parseFloatOrDefault(get('loadingGstRate'), existing?.loadingGstRate != null ? parseFloatOrDefault(existing.loadingGstRate, 18) : 18),
    otherCharges: parseFloatOrDefault(get('otherCharges'), existing ? parseFloatOrDefault(existing.otherCharges, 0) : 0),
    otherChargesLabel: rawOtherLabel !== undefined ? (rawOtherLabel ? String(rawOtherLabel).trim() : null) : (existing?.otherChargesLabel ?? null),
    otherChargesGstApplicable: get('otherChargesGstApplicable') !== undefined ? Boolean(get('otherChargesGstApplicable')) : Boolean(existing?.otherChargesGstApplicable),
    otherChargesGstRate: parseFloatOrDefault(get('otherChargesGstRate'), existing?.otherChargesGstRate != null ? parseFloatOrDefault(existing.otherChargesGstRate, 18) : 18),
    discountAmount: parseFloatOrDefault(get('discountAmount'), existing ? parseFloatOrDefault(existing.discountAmount, 0) : 0),
    roundOff: parseFloatOrDefault(get('roundOff'), existing ? parseFloatOrDefault(existing.roundOff, 0) : 0)
  };
};

// Helper to resolve category name and foreign key categoryId
const resolveCategoryData = async (catInput, catIdInput) => {
  let categoryId = catIdInput || null;
  let categoryName = (typeof catInput === 'string' ? catInput.trim() : '') || '';

  if (categoryId) {
    const cat = await prisma.expenseCategory.findUnique({ where: { id: categoryId } });
    if (cat) {
      return { categoryId: cat.id, category: cat.name };
    }
  }

  if (categoryName) {
    const cat = await prisma.expenseCategory.findFirst({
      where: {
        OR: [
          { name: { equals: categoryName, mode: 'insensitive' } },
          { code: { equals: categoryName, mode: 'insensitive' } }
        ]
      }
    });
    if (cat) {
      return { categoryId: cat.id, category: cat.name };
    }
  }

  return { categoryId, category: categoryName };
};

// Helper to get the next running sequential expense number (e.g. EXP-000001, EXP-000002)
const generateNextExpenseNumber = async (txOrPrisma = prisma) => {
  try {
    const query = `
      SELECT COALESCE(MAX(CAST(SUBSTRING("expenseNumber" FROM '^EXP-([0-9]+)$') AS INTEGER)), 0)::int AS max_num
      FROM "Expense"
      WHERE "expenseNumber" ~ '^EXP-[0-9]+$'
    `;
    const result = await txOrPrisma.$queryRawUnsafe(query);
    const row = Array.isArray(result) && result.length > 0 ? result[0] : null;

    if (row && row.max_num !== undefined && row.max_num !== null) {
      const nextNumber = Number(row.max_num) + 1;
      if (Number.isFinite(nextNumber) && nextNumber >= 1) {
        return `EXP-${String(nextNumber).padStart(6, '0')}`;
      }
    }

    if (row && row.expenseNumber) {
      const parts = String(row.expenseNumber).split('-');
      const lastNumber = parseInt(parts[1], 10);
      if (!isNaN(lastNumber)) {
        return `EXP-${String(lastNumber + 1).padStart(6, '0')}`;
      }
    }

    return 'EXP-000001';
  } catch (err) {
    console.error('Error generating next expense number:', err);
    return `EXP-${Date.now().toString().slice(-6)}`;
  }
};

// API Endpoint to peek next running expense number
const getNextExpenseNumber = async (req, res, next) => {
  try {
    const nextNumber = await generateNextExpenseNumber(prisma);
    res.json({ success: true, nextNumber });
  } catch (err) {
    next(err);
  }
};

// Formats expense record ensuring attachments is always an array
const formatExpenseResponse = (exp) => {
  if (!exp) return exp;
  let parsedAttachments = [];
  if (exp.attachments) {
    if (Array.isArray(exp.attachments)) {
      parsedAttachments = exp.attachments;
    } else if (typeof exp.attachments === 'string') {
      try {
        parsedAttachments = JSON.parse(exp.attachments);
      } catch (_) {
        parsedAttachments = [];
      }
    }
  }
  return {
    ...exp,
    attachments: parsedAttachments
  };
};

// Upload multi-file attachments (PDF / Images) into dedicated expense folders
const uploadExpenseAttachments = async (req, res, next) => {
  try {
    const files = req.files || (req.file ? [req.file] : []);
    if (!files || files.length === 0) {
      return res.status(400).json({ error: 'No files provided for upload.' });
    }

    const expenseId = req.body.expenseId || `temp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const { dir, safeId } = expenseStorage.getExpenseDir(expenseId);

    const savedFiles = [];
    for (const f of files) {
      const ext = path.extname(f.originalname) || '';
      const base = path.basename(f.originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      const uniqueName = `${Date.now()}_${Math.random().toString(36).substring(2, 6)}_${base}${ext}`;
      const filePath = path.join(dir, uniqueName);

      fs.writeFileSync(filePath, f.buffer);

      const fileObj = {
        id: `att_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
        name: f.originalname,
        originalName: f.originalname,
        url: `/uploads/expenses/${safeId}/${uniqueName}`,
        size: f.size,
        type: f.mimetype,
        uploadedAt: new Date().toISOString()
      };
      savedFiles.push(fileObj);
    }

    // If an existing expense was provided, append to its database record
    if (req.body.expenseId && !req.body.expenseId.startsWith('temp_')) {
      const existing = await prisma.expense.findUnique({ where: { id: req.body.expenseId } });
      if (existing) {
        let currentAttachments = [];
        if (existing.attachments) {
          try {
            currentAttachments = JSON.parse(existing.attachments);
          } catch (_) {}
        }
        const updated = [...currentAttachments, ...savedFiles];
        await prisma.expense.update({
          where: { id: req.body.expenseId },
          data: { attachments: JSON.stringify(updated) }
        });
      }
    }

    res.json({
      success: true,
      files: savedFiles,
      expenseId: safeId
    });
  } catch (err) {
    next(err);
  }
};

// Remove single attachment file permanently from server storage
const removeExpenseAttachmentFile = async (req, res, next) => {
  try {
    const { expenseId, url, fileId } = req.body;
    if (!url && !fileId) {
      return res.status(400).json({ error: 'File URL or File ID is required.' });
    }

    let deletedFromDisk = false;
    if (url) {
      deletedFromDisk = expenseStorage.deleteExpenseAttachmentFile(url);
    }

    if (expenseId && !expenseId.startsWith('temp_')) {
      const existing = await prisma.expense.findUnique({ where: { id: expenseId } });
      if (existing && existing.attachments) {
        try {
          let currentList = JSON.parse(existing.attachments);
          if (Array.isArray(currentList)) {
            const target = currentList.find(it => (url && it.url === url) || (fileId && it.id === fileId));
            if (target && !deletedFromDisk) {
              expenseStorage.deleteExpenseAttachmentFile(target.url);
            }
            const filtered = currentList.filter(it => !((url && it.url === url) || (fileId && it.id === fileId)));
            await prisma.expense.update({
              where: { id: expenseId },
              data: { attachments: filtered.length > 0 ? JSON.stringify(filtered) : null }
            });
          }
        } catch (_) {}
      }
    }

    res.json({ success: true, message: 'Attachment permanently deleted from server storage.' });
  } catch (err) {
    next(err);
  }
};

// Create Expense (handles single or bulk automatically)
const createExpense = async (req, res, next) => {
  try {
    // If an array or { expenses: [...] } is passed, route to bulk creation
    if (Array.isArray(req.body) || (req.body.expenses && Array.isArray(req.body.expenses))) {
      return createBulkExpenses(req, res, next);
    }

    const {
      expenseNumber,
      title, amount, category, categoryId, date, notes, attachments,
      isSupplierExpense, supplierId, supplierName, supplierGstin,
      invoiceNo, invoiceDate, taxableAmount, gstPercentage,
      cgstAmount, sgstAmount, igstAmount, totalAmount, isInterState, hsnSacCode,
      // Payment fields
      paymentMode, paymentStatus, paidAmount, paymentRef, paymentImage, paymentNotes,
      // Breakdown charges with individual tax rates
      shippingAmount, shippingGstApplicable, shippingGstRate,
      packingAmount, packingGstApplicable, packingGstRate,
      loadingAmount, loadingGstApplicable, loadingGstRate,
      otherCharges, otherChargesGstApplicable, otherChargesGstRate,
      discountAmount
    } = req.body;
    const userId = req.user.id;

    if (!title || amount === undefined || (!category && !categoryId) || !date) {
      return res.status(400).json({ error: 'Title, amount, category, and date are required.' });
    }

    const numericAmount = parseFloat(amount);
    if (isNaN(numericAmount) || numericAmount < 0) {
      return res.status(400).json({ error: 'Amount must be a positive number.' });
    }

    const { categoryId: resolvedCatId, category: resolvedCatName } = await resolveCategoryData(category, categoryId);

    let finalSupplierName = supplierName ? String(supplierName).trim() : null;
    let finalSupplierGstin = supplierGstin ? String(supplierGstin).trim() : null;
    if (supplierId && (!finalSupplierName || !finalSupplierGstin)) {
      try {
        const sup = await prisma.supplier.findUnique({ where: { id: supplierId } });
        if (sup) {
          finalSupplierName = sup.name;
          finalSupplierGstin = sup.gstin || null;
        }
      } catch (_) {}
    }

    const numTaxable = (taxableAmount !== undefined && taxableAmount !== null && taxableAmount !== '')
      ? parseFloat(taxableAmount)
      : numericAmount;
    const numGstPct = (gstPercentage !== undefined && gstPercentage !== null && gstPercentage !== '')
      ? parseFloat(gstPercentage)
      : 0;
    const numCgst = (cgstAmount !== undefined && cgstAmount !== null && cgstAmount !== '')
      ? parseFloat(cgstAmount)
      : 0;
    const numSgst = (sgstAmount !== undefined && sgstAmount !== null && sgstAmount !== '')
      ? parseFloat(sgstAmount)
      : 0;
    const numIgst = (igstAmount !== undefined && igstAmount !== null && igstAmount !== '')
      ? parseFloat(igstAmount)
      : 0;
    const numTotal = (totalAmount !== undefined && totalAmount !== null && totalAmount !== '')
      ? parseFloat(totalAmount)
      : (numericAmount || (numTaxable + numCgst + numSgst + numIgst));

    let parsedAttachments = [];
    if (attachments) {
      parsedAttachments = Array.isArray(attachments)
        ? attachments
        : (typeof attachments === 'string' ? JSON.parse(attachments) : []);
    }

    // Running Expense Number (e.g. EXP-000001)
    const finalExpenseNumber = (expenseNumber && String(expenseNumber).trim())
      ? String(expenseNumber).trim()
      : await generateNextExpenseNumber(prisma);

    const resolvedTotal = numTotal || numericAmount;
    const finalTitle = title.trim().toUpperCase();
    const chargesAndPayment = buildExpenseChargesAndPayment(req.body, {
      expenseNumber: finalExpenseNumber,
      totalAmount: resolvedTotal,
      uniqueKey: Date.now().toString()
    });

    const expense = await prisma.expense.create({
      data: {
        expenseNumber: finalExpenseNumber,
        title: finalTitle,
        amount: resolvedTotal,
        category: resolvedCatName,
        categoryId: resolvedCatId,
        date: new Date(date),
        notes: notes ? String(notes).trim() : null,
        attachments: parsedAttachments.length > 0 ? JSON.stringify(parsedAttachments) : null,
        isSupplierExpense: Boolean(isSupplierExpense || supplierId),
        supplierId: supplierId || null,
        supplierName: finalSupplierName,
        supplierGstin: finalSupplierGstin,
        invoiceNo: invoiceNo ? String(invoiceNo).trim() : null,
        invoiceDate: invoiceDate ? new Date(invoiceDate) : null,
        taxableAmount: numTaxable,
        gstPercentage: numGstPct,
        cgstAmount: numCgst,
        sgstAmount: numSgst,
        igstAmount: numIgst,
        totalAmount: numTotal,
        isInterState: Boolean(isInterState),
        hsnSacCode: hsnSacCode ? String(hsnSacCode).trim() : null,
        ...chargesAndPayment,
        createdBy: userId
      },
      include: {
        expenseCategory: { select: { id: true, name: true, code: true } }
      }
    });

    // Re-organize temporary uploaded files into dedicated expenseId directory
    if (parsedAttachments.length > 0) {
      const relocated = expenseStorage.organizeAttachmentsForExpense(expense.id, parsedAttachments);
      await prisma.expense.update({
        where: { id: expense.id },
        data: { attachments: JSON.stringify(relocated) }
      });
      expense.attachments = relocated;
    } else {
      expense.attachments = [];
    }

    // Write Audit Log
    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || 'unknown';
    await prisma.auditLog.create({
      data: {
        userId,
        action: 'CREATE',
        tableName: 'Expense',
        recordId: expense.id,
        oldValue: {},
        newValue: expense,
        ip: clientIp
      }
    });

    // Send Notification
    try {
      await notificationService.createNotification({
        type: 'EXPENSE_CREATED',
        recipient_roles: ['MAIN_MASTER', 'PURCHASE_ACCOUNTANT'],
        sender_role: req.user.role,
        sender_id: userId,
        reference_type: 'EXPENSE',
        reference_id: expense.id,
        event_at: new Date(),
        message: `New expense of ₹${numericAmount.toLocaleString('en-IN')} for "${title}" recorded by ${req.user.name || 'Accountant'}.`,
        metadata: { expenseId: expense.id, title, amount: numericAmount, category: resolvedCatName }
      });
    } catch (notifErr) {
      console.error('Failed to trigger notification for expense creation:', notifErr);
    }

    res.status(201).json({ success: true, expense: formatExpenseResponse(expense) });
  } catch (err) {
    next(err);
  }
};

// Create Multiple Expenses in Batch
const createBulkExpenses = async (req, res, next) => {
  try {
    const rawList = req.body.expenses || (Array.isArray(req.body) ? req.body : []);
    const userId = req.user.id;

    if (!Array.isArray(rawList) || rawList.length === 0) {
      return res.status(400).json({ error: 'No expenses provided in bulk list.' });
    }

    // Determine sequential running numbers starting from next available
    const startNextNumStr = await generateNextExpenseNumber(prisma);
    const startSeq = parseInt(startNextNumStr.split('-')[1], 10) || 1;

    const validExpenses = [];
    for (let i = 0; i < rawList.length; i++) {
      const item = rawList[i];
      if (!item.title || item.amount === undefined || (!item.category && !item.categoryId) || !item.date) {
        return res.status(400).json({
          error: `Row #${i + 1} is missing required fields (Date, Category, Title, or Amount).`
        });
      }
      const numAmt = parseFloat(item.amount);
      if (isNaN(numAmt) || numAmt <= 0) {
        return res.status(400).json({
          error: `Row #${i + 1} amount must be a positive number.`
        });
      }

      const { categoryId: resolvedCatId, category: resolvedCatName } = await resolveCategoryData(item.category, item.categoryId);

      let atts = [];
      if (item.attachments) {
        atts = Array.isArray(item.attachments)
          ? item.attachments
          : (typeof item.attachments === 'string' ? JSON.parse(item.attachments) : []);
      }

      const numTaxable = (item.taxableAmount !== undefined && item.taxableAmount !== null && item.taxableAmount !== '')
        ? parseFloat(item.taxableAmount)
        : numAmt;
      const numGstPct = (item.gstPercentage !== undefined && item.gstPercentage !== null && item.gstPercentage !== '')
        ? parseFloat(item.gstPercentage)
        : 0;
      const numCgst = (item.cgstAmount !== undefined && item.cgstAmount !== null && item.cgstAmount !== '')
        ? parseFloat(item.cgstAmount)
        : 0;
      const numSgst = (item.sgstAmount !== undefined && item.sgstAmount !== null && item.sgstAmount !== '')
        ? parseFloat(item.sgstAmount)
        : 0;
      const numIgst = (item.igstAmount !== undefined && item.igstAmount !== null && item.igstAmount !== '')
        ? parseFloat(item.igstAmount)
        : 0;
      const numTotal = (item.totalAmount !== undefined && item.totalAmount !== null && item.totalAmount !== '')
        ? parseFloat(item.totalAmount)
        : (numAmt || (numTaxable + numCgst + numSgst + numIgst));

      const rowExpenseNumber = (item.expenseNumber && String(item.expenseNumber).trim())
        ? String(item.expenseNumber).trim()
        : `EXP-${String(startSeq + i).padStart(6, '0')}`;

      const rowChargesAndPayment = buildExpenseChargesAndPayment(item, {
        fallback: req.body,
        expenseNumber: rowExpenseNumber,
        totalAmount: numTotal,
        uniqueKey: `row_${i}_${Date.now()}`
      });

      validExpenses.push({
        expenseNumber: rowExpenseNumber,
        title: item.title.trim().toUpperCase(),
        amount: numTotal || numAmt,
        category: resolvedCatName,
        categoryId: resolvedCatId,
        date: new Date(item.date),
        notes: item.notes ? String(item.notes).trim() : null,
        attachments: atts.length > 0 ? JSON.stringify(atts) : null,
        rawAttachments: atts,
        isSupplierExpense: Boolean(item.isSupplierExpense || item.supplierId),
        supplierId: item.supplierId || null,
        supplierName: item.supplierName ? String(item.supplierName).trim() : null,
        supplierGstin: item.supplierGstin ? String(item.supplierGstin).trim() : null,
        invoiceNo: item.invoiceNo ? String(item.invoiceNo).trim() : null,
        invoiceDate: item.invoiceDate ? new Date(item.invoiceDate) : null,
        taxableAmount: numTaxable,
        gstPercentage: numGstPct,
        cgstAmount: numCgst,
        sgstAmount: numSgst,
        igstAmount: numIgst,
        totalAmount: numTotal,
        isInterState: Boolean(item.isInterState),
        hsnSacCode: item.hsnSacCode ? String(item.hsnSacCode).trim() : null,
        ...rowChargesAndPayment,
        createdBy: userId
      });
    }

    let totalBulkAmount = 0;
    validExpenses.forEach(e => { totalBulkAmount += e.amount; });

    const createdList = await prisma.$transaction(async (tx) => {
      const results = [];
      for (const item of validExpenses) {
        const { rawAttachments, ...dbData } = item;
        const exp = await tx.expense.create({
          data: dbData,
          include: { expenseCategory: { select: { id: true, name: true, code: true } } }
        });

        if (rawAttachments && rawAttachments.length > 0) {
          const relocated = expenseStorage.organizeAttachmentsForExpense(exp.id, rawAttachments);
          await tx.expense.update({
            where: { id: exp.id },
            data: { attachments: JSON.stringify(relocated) }
          });
          exp.attachments = relocated;
        } else {
          exp.attachments = [];
        }

        results.push(exp);
      }
      return results;
    });

    // Write Audit Log
    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || 'unknown';
    await prisma.auditLog.create({
      data: {
        userId,
        action: 'CREATE',
        tableName: 'Expense',
        recordId: `BULK_${createdList.length}`,
        oldValue: {},
        newValue: { count: createdList.length, totalAmount: totalBulkAmount },
        ip: clientIp
      }
    });

    // Send Notification
    try {
      await notificationService.createNotification({
        type: 'EXPENSE_CREATED',
        recipient_roles: ['MAIN_MASTER', 'PURCHASE_ACCOUNTANT'],
        sender_role: req.user.role,
        sender_id: userId,
        reference_type: 'EXPENSE',
        reference_id: createdList[0]?.id || 'BULK',
        event_at: new Date(),
        message: `Batch of ${createdList.length} expenses totaling ₹${totalBulkAmount.toLocaleString('en-IN')} recorded by ${req.user.name || 'Accountant'}.`,
        metadata: { count: createdList.length, totalAmount: totalBulkAmount }
      });
    } catch (notifErr) {
      console.error('Failed to trigger notification for bulk expense creation:', notifErr);
    }

    res.status(201).json({
      success: true,
      count: createdList.length,
      expenses: createdList.map(formatExpenseResponse)
    });
  } catch (err) {
    next(err);
  }
};

// Delete Multiple Expenses in Batch
const deleteBulkExpenses = async (req, res, next) => {
  try {
    const { ids } = req.body;
    const userId = req.user.id;

    if (!Array.isArray(ids) || ids.length === 0) {
      return res.status(400).json({ error: 'Please provide an array of expense IDs to delete.' });
    }

    const existingExpenses = await prisma.expense.findMany({
      where: { id: { in: ids } },
      select: { id: true, attachments: true, paymentImage: true }
    });

    const deleteResult = await prisma.expense.deleteMany({
      where: { id: { in: ids } }
    });

    // Storage Management: Permanently delete folders, attachment files, and payment images from disk
    for (const exp of existingExpenses) {
      expenseStorage.deleteExpenseFolder(exp.id);
      if (exp.attachments) {
        expenseStorage.deleteExpenseAttachmentFile(exp.attachments);
      }
      if (exp.paymentImage) {
        paymentStorage.deletePaymentImageFromDisk(exp.paymentImage);
      }
    }

    // Audit log
    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || 'unknown';
    await prisma.auditLog.create({
      data: {
        userId,
        action: 'DELETE',
        tableName: 'Expense',
        recordId: `BULK_${deleteResult.count}`,
        oldValue: { ids },
        newValue: {},
        ip: clientIp
      }
    });

    await notificationService.createNotification({
      type: 'EXPENSE_DELETED',
      recipient_roles: ['MAIN_MASTER', 'SUPERVISOR', 'PURCHASE_ACCOUNTANT'],
      sender_role: req.user?.role || 'SYSTEM',
      sender_id: userId,
      reference_type: 'EXPENSE',
      reference_id: `BULK_${deleteResult.count}`,
      message: `${deleteResult.count} expense entries deleted by ${req.user?.name || req.user?.username || 'Staff'}.`,
      metadata: { count: deleteResult.count, ids }
    });

    res.json({ success: true, count: deleteResult.count, message: `${deleteResult.count} expenses deleted successfully.` });
  } catch (err) {
    next(err);
  }
};

// Get Expenses list with optional filtering
const getExpenses = async (req, res, next) => {
  try {
    const { search, category, categories, categoryId, startDate, endDate } = req.query;

    const where = {};

    if (categoryId) {
      where.categoryId = categoryId;
    }

    // Support single or multiple categories
    const rawCat = categories || category;
    if (rawCat) {
      const catList = Array.isArray(rawCat)
        ? rawCat
        : String(rawCat).split(',').map(c => c.trim()).filter(Boolean);
      if (catList.length === 1) {
        where.category = catList[0];
      } else if (catList.length > 1) {
        where.category = { in: catList };
      }
    }

    if (startDate || endDate) {
      where.date = {};
      if (startDate) where.date.gte = new Date(startDate);
      if (endDate) where.date.lte = new Date(endDate);
    }

    if (req.query.supplierId) {
      where.supplierId = req.query.supplierId;
    }
    if (req.query.isSupplierExpense !== undefined && req.query.isSupplierExpense !== '') {
      where.isSupplierExpense = req.query.isSupplierExpense === 'true' || req.query.isSupplierExpense === true;
    }
    if (req.query.paymentStatus) {
      where.paymentStatus = req.query.paymentStatus;
    }
    if (req.query.paymentMode) {
      where.paymentMode = req.query.paymentMode;
    }

    const expenses = await prisma.expense.findMany({
      where,
      orderBy: { date: 'desc' },
      include: {
        expenseCategory: {
          select: {
            id: true,
            name: true,
            code: true,
            status: true
          }
        },
        user: {
          select: {
            id: true,
            name: true,
            email: true
          }
        }
      }
    });

    const formattedExpenses = expenses.map(formatExpenseResponse);
    const result = search && String(search).trim()
      ? filterAndRankFuzzy(formattedExpenses, search, (e) => [
          e.expenseNumber,
          e.title,
          e.notes,
          e.category,
          e.supplierName,
          e.supplierGstin,
          e.invoiceNo,
          e.paymentMode,
          e.paymentRef,
          e.user?.name
        ])
      : formattedExpenses;

    res.json(result);
  } catch (err) {
    next(err);
  }
};

// Update Expense
const updateExpense = async (req, res, next) => {
  try {
    const { id } = req.params;
    const {
      expenseNumber,
      title, amount, category, categoryId, date, notes, attachments,
      isSupplierExpense, supplierId, supplierName, supplierGstin,
      invoiceNo, invoiceDate, taxableAmount, gstPercentage,
      cgstAmount, sgstAmount, igstAmount, totalAmount, isInterState, hsnSacCode,
      // Payment fields
      paymentMode, paymentStatus, paidAmount, paymentRef, paymentImage, paymentNotes,
      // Breakdown charges
      shippingAmount, shippingGstApplicable, shippingGstRate,
      packingAmount, packingGstApplicable, packingGstRate,
      loadingAmount, loadingGstApplicable, loadingGstRate,
      otherCharges, otherChargesGstApplicable, otherChargesGstRate,
      discountAmount
    } = req.body;
    const userId = req.user.id;

    if (!title || amount === undefined || (!category && !categoryId) || !date) {
      return res.status(400).json({ error: 'Title, amount, category, and date are required.' });
    }

    const numericAmount = parseFloat(amount);
    if (isNaN(numericAmount) || numericAmount < 0) {
      return res.status(400).json({ error: 'Amount must be a positive number.' });
    }

    const existing = await prisma.expense.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Expense not found.' });
    }

    let finalSupplierName = supplierName !== undefined ? (supplierName ? String(supplierName).trim() : null) : existing.supplierName;
    let finalSupplierGstin = supplierGstin !== undefined ? (supplierGstin ? String(supplierGstin).trim() : null) : existing.supplierGstin;
    const targetSupplierId = supplierId !== undefined ? (supplierId || null) : existing.supplierId;

    if (targetSupplierId && (!finalSupplierName || !finalSupplierGstin)) {
      try {
        const sup = await prisma.supplier.findUnique({ where: { id: targetSupplierId } });
        if (sup) {
          finalSupplierName = sup.name;
          finalSupplierGstin = sup.gstin || null;
        }
      } catch (_) {}
    }

    const numTaxable = (taxableAmount !== undefined && taxableAmount !== null && taxableAmount !== '')
      ? parseFloat(taxableAmount)
      : (existing.taxableAmount ? parseFloat(existing.taxableAmount) : numericAmount);
    const numGstPct = (gstPercentage !== undefined && gstPercentage !== null && gstPercentage !== '')
      ? parseFloat(gstPercentage)
      : (existing.gstPercentage ? parseFloat(existing.gstPercentage) : 0);
    const numCgst = (cgstAmount !== undefined && cgstAmount !== null && cgstAmount !== '')
      ? parseFloat(cgstAmount)
      : (existing.cgstAmount ? parseFloat(existing.cgstAmount) : 0);
    const numSgst = (sgstAmount !== undefined && sgstAmount !== null && sgstAmount !== '')
      ? parseFloat(sgstAmount)
      : (existing.sgstAmount ? parseFloat(existing.sgstAmount) : 0);
    const numIgst = (igstAmount !== undefined && igstAmount !== null && igstAmount !== '')
      ? parseFloat(igstAmount)
      : (existing.igstAmount ? parseFloat(existing.igstAmount) : 0);
    const numTotal = (totalAmount !== undefined && totalAmount !== null && totalAmount !== '')
      ? parseFloat(totalAmount)
      : (numericAmount || (numTaxable + numCgst + numSgst + numIgst));

    // Storage Management: Prune removed attachments from disk to free up space
    let incomingAttachments = [];
    if (attachments !== undefined) {
      incomingAttachments = Array.isArray(attachments)
        ? attachments
        : (typeof attachments === 'string' ? JSON.parse(attachments) : []);
      expenseStorage.pruneOrphanedExpenseAttachments(existing.attachments, incomingAttachments);
    } else {
      try {
        incomingAttachments = existing.attachments ? JSON.parse(existing.attachments) : [];
      } catch (_) {}
    }

    // Reorganize files into expense folder
    const finalAttachments = expenseStorage.organizeAttachmentsForExpense(id, incomingAttachments);

    const { categoryId: resolvedCatId, category: resolvedCatName } = await resolveCategoryData(category, categoryId);

    const resolvedTotal = numTotal || numericAmount;
    const finalTitle = title.trim().toUpperCase();
    const incomingExpenseNo = expenseNumber !== undefined && expenseNumber !== null ? String(expenseNumber).trim() : '';
    const existingExpenseNo = existing.expenseNumber ? String(existing.expenseNumber).trim() : '';
    const resolvedExpenseNo = incomingExpenseNo || existingExpenseNo || await generateNextExpenseNumber(prisma);
    const chargesAndPayment = buildExpenseChargesAndPayment(req.body, {
      existing,
      expenseNumber: resolvedExpenseNo,
      totalAmount: resolvedTotal,
      uniqueKey: Date.now().toString()
    });

    const expense = await prisma.expense.update({
      where: { id },
      data: {
        expenseNumber: resolvedExpenseNo,
        title: finalTitle,
        amount: resolvedTotal,
        category: resolvedCatName,
        categoryId: resolvedCatId,
        date: new Date(date),
        notes: notes !== undefined ? (notes ? String(notes).trim() : null) : existing.notes,
        attachments: finalAttachments.length > 0 ? JSON.stringify(finalAttachments) : null,
        isSupplierExpense: isSupplierExpense !== undefined ? Boolean(isSupplierExpense || targetSupplierId) : existing.isSupplierExpense,
        supplierId: targetSupplierId,
        supplierName: finalSupplierName,
        supplierGstin: finalSupplierGstin,
        invoiceNo: invoiceNo !== undefined ? (invoiceNo ? String(invoiceNo).trim() : null) : existing.invoiceNo,
        invoiceDate: invoiceDate !== undefined ? (invoiceDate ? new Date(invoiceDate) : null) : existing.invoiceDate,
        taxableAmount: numTaxable,
        gstPercentage: numGstPct,
        cgstAmount: numCgst,
        sgstAmount: numSgst,
        igstAmount: numIgst,
        totalAmount: numTotal,
        isInterState: isInterState !== undefined ? Boolean(isInterState) : existing.isInterState,
        hsnSacCode: hsnSacCode !== undefined ? (hsnSacCode ? String(hsnSacCode).trim() : null) : existing.hsnSacCode,
        ...chargesAndPayment
      },
      include: {
        expenseCategory: { select: { id: true, name: true, code: true, status: true, expenseWithSupplier: true, defaultGstRate: true, hsnSacCode: true } },
        user: { select: { id: true, name: true, email: true } }
      }
    });

    // Write Audit Log
    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || 'unknown';
    await prisma.auditLog.create({
      data: {
        userId,
        action: 'UPDATE',
        tableName: 'Expense',
        recordId: id,
        oldValue: existing,
        newValue: expense,
        ip: clientIp
      }
    });

    // Send Notification
    try {
      await notificationService.createNotification({
        type: 'EXPENSE_UPDATED',
        recipient_roles: ['MAIN_MASTER', 'PURCHASE_ACCOUNTANT'],
        sender_role: req.user.role,
        sender_id: userId,
        reference_type: 'EXPENSE',
        reference_id: id,
        event_at: new Date(),
        message: `Expense "${title}" updated to ₹${numericAmount.toLocaleString('en-IN')} by ${req.user.name || 'Accountant'}.`,
        metadata: { expenseId: id, title, amount: numericAmount, category: resolvedCatName }
      });
    } catch (notifErr) {
      console.error('Failed to trigger notification for expense update:', notifErr);
    }

    res.json({ success: true, expense: formatExpenseResponse(expense) });
  } catch (err) {
    next(err);
  }
};

// Delete Expense
const deleteExpense = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user.id;

    const existing = await prisma.expense.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Expense not found.' });
    }

    await prisma.expense.delete({ where: { id } });

    // Storage Management: Permanently delete entire directory, attachments, and payment proof from disk
    expenseStorage.deleteExpenseFolder(id);
    if (existing.attachments) {
      expenseStorage.deleteExpenseAttachmentFile(existing.attachments);
    }
    if (existing.paymentImage) {
      paymentStorage.deletePaymentImageFromDisk(existing.paymentImage);
    }

    // Write Audit Log
    const clientIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.ip || 'unknown';
    await prisma.auditLog.create({
      data: {
        userId,
        action: 'DELETE',
        tableName: 'Expense',
        recordId: id,
        oldValue: existing,
        newValue: {},
        ip: clientIp
      }
    });

    // Send Notification
    try {
      await notificationService.createNotification({
        type: 'EXPENSE_DELETED',
        recipient_roles: ['MAIN_MASTER', 'PURCHASE_ACCOUNTANT'],
        sender_role: req.user.role,
        sender_id: userId,
        reference_type: 'EXPENSE',
        reference_id: id,
        event_at: new Date(),
        message: `Expense "${existing.title}" of ₹${parseFloat(existing.amount).toLocaleString('en-IN')} was deleted by ${req.user.name || 'Accountant'}.`,
        metadata: { expenseId: id, title: existing.title, amount: parseFloat(existing.amount) }
      });
    } catch (notifErr) {
      console.error('Failed to trigger notification for expense deletion:', notifErr);
    }

    res.json({ success: true, message: 'Expense and all associated attachments deleted successfully.' });
  } catch (err) {
    next(err);
  }
};

// Get Expenses Summary
const getExpensesSummary = async (req, res, next) => {
  try {
    // Total expenses (all time)
    const totalAgg = await prisma.expense.aggregate({
      _sum: { amount: true }
    });
    const totalExpenses = totalAgg._sum.amount ? parseFloat(totalAgg._sum.amount) : 0;

    // Monthly expenses (current month)
    const now = new Date();
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthlyAgg = await prisma.expense.aggregate({
      _sum: { amount: true },
      where: { date: { gte: startOfMonth } }
    });
    const monthlyExpenses = monthlyAgg._sum.amount ? parseFloat(monthlyAgg._sum.amount) : 0;

    // Group by category to see breakdown
    const categoryGroup = await prisma.expense.groupBy({
      by: ['category'],
      _sum: { amount: true }
    });

    const categoryBreakdown = categoryGroup.map(item => ({
      category: item.category,
      amount: item._sum.amount ? parseFloat(item._sum.amount) : 0
    }));

    // Recent 5 expenses
    const recentExpenses = await prisma.expense.findMany({
      take: 5,
      orderBy: { date: 'desc' },
      include: {
        expenseCategory: {
          select: { id: true, name: true, code: true }
        },
        user: {
          select: {
            name: true
          }
        }
      }
    });

    res.json({
      total: totalExpenses,
      monthly: monthlyExpenses,
      categoryBreakdown,
      recent: recentExpenses.map(formatExpenseResponse)
    });
  } catch (err) {
    next(err);
  }
};

// ============================================================================
// ENTERPRISE FINANCE & ACCOUNTING CONTROLLER METHODS
// ============================================================================

/**
 * Get Finance Dashboard KPIs, Charts, and Attention Items
 */
const getFinanceDashboard = async (req, res, next) => {
  try {
    const { direction = 'ALL', from, to } = req.query;

    let dirClause = '1=1';
    if (direction === 'PAYABLE') dirClause = "direction = 'PAYABLE'";
    if (direction === 'RECEIVABLE') dirClause = "direction = 'RECEIVABLE'";

    let dateClause = '1=1';
    if (from) dateClause += ` AND doc_date >= '${from}'::date`;
    if (to) dateClause += ` AND doc_date <= '${to}'::date`;

    // 1. Core KPIs
    const kpiRows = await prisma.$queryRawUnsafe(`
      SELECT 
        COALESCE(SUM(grand_total), 0)::numeric(14,2) AS total_billed,
        COALESCE(SUM(paid_amount), 0)::numeric(14,2) AS total_paid,
        COALESCE(SUM(advance_amount), 0)::numeric(14,2) AS total_advance,
        COALESCE(SUM(balance), 0)::numeric(14,2) AS total_outstanding,
        COUNT(CASE WHEN is_overdue THEN 1 END)::int AS overdue_count,
        COALESCE(SUM(CASE WHEN is_overdue THEN balance ELSE 0 END), 0)::numeric(14,2) AS overdue_amount
      FROM v_finance_documents
      WHERE ${dirClause} AND ${dateClause};
    `);

    // 2. GST Summary from v_gst_register
    const gstRows = await prisma.$queryRawUnsafe(`
      SELECT 
        COALESCE(SUM(total_itc), 0)::numeric(14,2) as itc_balance,
        COALESCE(SUM(total_output), 0)::numeric(14,2) as output_liability,
        COALESCE(SUM(net_gst_payable), 0)::numeric(14,2) as net_gst_payable,
        COALESCE(SUM(carry_forward_itc), 0)::numeric(14,2) as carry_forward_itc
      FROM v_gst_register;
    `);

    // 3. Monthly Trend (Last 6-12 Months)
    const trendRows = await prisma.$queryRawUnsafe(`
      SELECT 
        TO_CHAR(doc_date, 'YYYY-MM') as month,
        ROUND(COALESCE(SUM(grand_total), 0), 2) as billed,
        ROUND(COALESCE(SUM(paid_amount), 0), 2) as paid,
        ROUND(COALESCE(SUM(balance), 0), 2) as outstanding
      FROM v_finance_documents
      WHERE ${dirClause}
      GROUP BY TO_CHAR(doc_date, 'YYYY-MM')
      ORDER BY month ASC;
    `);

    // 4. Aging Buckets
    const agingRows = await prisma.$queryRawUnsafe(`
      SELECT 
        age_bucket,
        ROUND(COALESCE(SUM(balance), 0), 2) as amount,
        COUNT(*)::int as count
      FROM v_finance_documents
      WHERE ${dirClause} AND balance > 1
      GROUP BY age_bucket
      ORDER BY 
        CASE age_bucket
          WHEN 'Current' THEN 1
          WHEN '0-30' THEN 2
          WHEN '31-60' THEN 3
          WHEN '61-90' THEN 4
          ELSE 5
        END;
    `);

    // 5. Expense Share by Category
    const expenseShares = await prisma.$queryRawUnsafe(`
      SELECT 
        COALESCE(category, 'General') as category,
        ROUND(SUM(COALESCE("totalAmount", amount, 0)), 2) as total_amount,
        COUNT(*)::int as count
      FROM "Expense"
      GROUP BY COALESCE(category, 'General')
      ORDER BY total_amount DESC;
    `);

    // 6. Top 5 Suppliers by Outstanding
    const topSuppliers = await prisma.$queryRawUnsafe(`
      SELECT MAX(party_id) as party_id, party_name, ROUND(SUM(balance), 2) as outstanding
      FROM v_finance_documents
      WHERE direction = 'PAYABLE' AND balance > 1
      GROUP BY party_name
      ORDER BY outstanding DESC
      LIMIT 5;
    `);

    // 7. Top 5 Customers by Receivable
    const topCustomers = await prisma.$queryRawUnsafe(`
      SELECT MAX(party_id) as party_id, party_name, ROUND(SUM(balance), 2) as receivable
      FROM v_finance_documents
      WHERE direction = 'RECEIVABLE' AND balance > 1
      GROUP BY party_name
      ORDER BY receivable DESC
      LIMIT 5;
    `);

    // 8. Needs Attention List (Overdue, Unallocated, and Delivered Tax Invoices)
    const attentionItems = await prisma.$queryRawUnsafe(`
      SELECT 
        doc_type, doc_id, doc_no, doc_date, due_date, party_name, grand_total, balance, payment_status, is_overdue, overdue_days, fulfilment_status,
        CASE 
          WHEN is_overdue THEN 'Overdue Payment (' || overdue_days || ' days past due)'
          WHEN doc_type IN ('SALES_INVOICE', 'SALES_ORDER') AND fulfilment_status = 'COMPLETE' AND payment_status = 'UNPAID' THEN 'Tax Invoice Delivered - Payment Pending'
          WHEN doc_type = 'PURCHASE_ORDER' AND fulfilment_status = 'COMPLETE' AND balance > 1 THEN 'GRN Received - Bill Pending Payment'
          ELSE 'Needs Review'
        END as alert_reason
      FROM v_finance_documents
      WHERE (is_overdue = true OR (fulfilment_status = 'COMPLETE' AND balance > 1))
      ORDER BY overdue_days DESC, grand_total DESC
      LIMIT 10;
    `);

    // 9. Split by Direction (Payable vs Receivable totals)
    const splitRows = await prisma.$queryRawUnsafe(`
      SELECT 
        direction,
        COALESCE(SUM(grand_total), 0)::numeric(14,2) AS total_billed,
        COALESCE(SUM(paid_amount), 0)::numeric(14,2) AS total_paid,
        COALESCE(SUM(advance_amount), 0)::numeric(14,2) AS total_advance,
        COALESCE(SUM(balance), 0)::numeric(14,2) AS total_outstanding,
        COUNT(CASE WHEN is_overdue THEN 1 END)::int AS overdue_count,
        COALESCE(SUM(CASE WHEN is_overdue THEN balance ELSE 0 END), 0)::numeric(14,2) AS overdue_amount
      FROM v_finance_documents
      WHERE ${dateClause}
      GROUP BY direction;
    `);

    // 10. Document Type Breakdown (Raw Materials, Capital Assets, Expenses, Sales Tax Invoices)
    const docTypeSummary = await prisma.$queryRawUnsafe(`
      SELECT 
        doc_type,
        direction,
        COUNT(*)::int as count,
        COALESCE(SUM(grand_total), 0)::numeric(14,2) AS total,
        COALESCE(SUM(paid_amount), 0)::numeric(14,2) AS paid,
        COALESCE(SUM(balance), 0)::numeric(14,2) AS balance
      FROM v_finance_documents
      WHERE ${dateClause}
      GROUP BY doc_type, direction
      ORDER BY total DESC;
    `);

    // 11. Live Bank & Cash Liquidity Balances (populated strictly from bank_statement_accounts + bank_txn — never demo bank_accounts seeds)
    let bankRows = [];
    let totalLiquidCash = 0;

    // 12. Recent Realized Transactions
    const recentPayments = await prisma.$queryRawUnsafe(`
      SELECT p.id::text as id, p.payment_no, p.pay_date, p.amount::numeric(14,2) as amount, 
             p.direction, p.mode, p.reference_no, p.notes,
             p.party_id::text as party_id,
             p.bank_account_id::text as bank_account_id,
             COALESCE(pt.name, 'Internal') as party_name,
             COALESCE(b.name, 'Cash / Bank') as account_name
      FROM payments p
      LEFT JOIN parties pt ON pt.id = p.party_id
      LEFT JOIN bank_accounts b ON b.id = p.bank_account_id
      WHERE p.is_reversed = false
      ORDER BY p.pay_date DESC, p.id DESC
      LIMIT 8;
    `);

    // 13. Upcoming Dues in Next 30 Days
    const upcomingDues = await prisma.$queryRawUnsafe(`
      SELECT 
        doc_type, doc_id, doc_no, doc_date, due_date, party_name, grand_total, balance, direction
      FROM v_finance_documents
      WHERE balance > 1 AND due_date >= CURRENT_DATE AND due_date <= (CURRENT_DATE + INTERVAL '30 days')
      ORDER BY due_date ASC
      LIMIT 6;
    `);

    // 14. Cash Inflow vs Outflow Historical Trend
    const cashFlowTrend = await prisma.$queryRawUnsafe(`
      SELECT 
        TO_CHAR(doc_date, 'YYYY-MM') as month,
        ROUND(COALESCE(SUM(CASE WHEN direction = 'RECEIVABLE' THEN paid_amount ELSE 0 END), 0), 2) as cash_inflow,
        ROUND(COALESCE(SUM(CASE WHEN direction = 'PAYABLE' THEN paid_amount ELSE 0 END), 0), 2) as cash_outflow,
        ROUND(COALESCE(SUM(CASE WHEN direction = 'RECEIVABLE' THEN grand_total ELSE 0 END), 0), 2) as revenue_billed,
        ROUND(COALESCE(SUM(CASE WHEN direction = 'PAYABLE' THEN grand_total ELSE 0 END), 0), 2) as spend_billed
      FROM v_finance_documents
      GROUP BY TO_CHAR(doc_date, 'YYYY-MM')
      ORDER BY month ASC;
    `);

    // 15. Bank Statement Ledger Accounts, Transactions & GST Compliance Summary (Single Live Source of Truth)
    let bankLedgerSummary = {
      accountCount: 0,
      txnCount: 0,
      totalInward: 0,
      totalOutward: 0,
      netCashflow: 0,
      currentLedgerBalance: 0,
      needsGstReviewCount: 0,
      reviewedCount: 0,
      salesReceiptsTotal: 0,
      itcTaxEnteredTotal: 0
    };
    let bankStatementAccounts = [];
    let recentBankTxns = [];
    let bankMonthlyFlow = [];
    let partySummary = { totalParties: 0, customers: 0, suppliers: 0, ledgerEntries: 0 };

    try {
      let resolvedCompanyId = req.user?.companyId ? String(req.user.companyId) : null;
      if (!resolvedCompanyId) {
        const coRows = await prisma.$queryRawUnsafe(`SELECT id FROM company_details ORDER BY created_at ASC LIMIT 1;`);
        resolvedCompanyId = coRows?.[0]?.id ? String(coRows[0].id) : 'default';
      }

      const stmtParams = [resolvedCompanyId];
      let stmtDateCond = '';
      let stmtIdx = 2;
      if (from && /^\d{4}-\d{2}-\d{2}$/.test(String(from).trim())) {
        stmtDateCond += ` AND t.txn_date >= $${stmtIdx}::date`;
        stmtParams.push(String(from).trim());
        stmtIdx += 1;
      }
      if (to && /^\d{4}-\d{2}-\d{2}$/.test(String(to).trim())) {
        stmtDateCond += ` AND t.txn_date <= $${stmtIdx}::date`;
        stmtParams.push(String(to).trim());
        stmtIdx += 1;
      }

      const acctRows = await prisma.$queryRawUnsafe(`
        SELECT
          a.id::text as id,
          a.account_name,
          a.bank_name,
          a.account_number,
          a.ifsc_code,
          a.account_type,
          COALESCE(a.opening_balance, 0)::numeric(14,2) as opening_balance,
          COUNT(t.id)::int as txn_count,
          COALESCE(SUM(t.credit), 0)::numeric(14,2) as total_inward,
          COALESCE(SUM(t.debit), 0)::numeric(14,2) as total_outward,
          (
            SELECT bt.balance::numeric(14,2)
            FROM bank_txn bt
            WHERE bt.company_id = a.company_id
              AND bt.bank_account_id = a.id
              AND bt.is_deleted = false
              AND bt.balance IS NOT NULL
            ORDER BY bt.txn_date DESC, bt.sort_order DESC, bt.created_at DESC
            LIMIT 1
          ) as latest_balance
        FROM bank_statement_accounts a
        LEFT JOIN bank_txn t
          ON t.bank_account_id = a.id AND t.company_id = $1 AND t.is_deleted = false${stmtDateCond}
        WHERE a.company_id = $1
          AND COALESCE(a.is_deleted, false) = false
          AND a.is_active = true
        GROUP BY a.id
        ORDER BY a.is_default DESC, a.sort_order ASC, a.id ASC;
      `, ...stmtParams);

      bankStatementAccounts = (acctRows || []).map((a) => {
        const opening = Number(a.opening_balance || 0);
        const inward = Number(a.total_inward || 0);
        const outward = Number(a.total_outward || 0);
        const hasLatestBalance = a.latest_balance !== null && a.latest_balance !== undefined && a.latest_balance !== '';
        const currentBalance = hasLatestBalance
          ? Number(Number(a.latest_balance).toFixed(2))
          : Number((opening + inward - outward).toFixed(2));
        return {
          ...a,
          opening_balance: opening,
          total_inward: inward,
          total_outward: outward,
          latest_balance: hasLatestBalance ? currentBalance : null,
          current_balance: currentBalance
        };
      });

      // Mirror live bank_statement_accounts directly into Treasury & Liquid Cash Balances (zero demo rows)
      bankRows = bankStatementAccounts.map((a) => ({
        id: String(a.id),
        name: a.account_name,
        type: String(a.account_type || 'BANK').toUpperCase(),
        current_balance: a.current_balance,
        account_number: a.account_number || '',
        ifsc_code: a.ifsc_code || '',
        bank_name: a.bank_name || '',
        txn_count: Number(a.txn_count || 0)
      }));
      totalLiquidCash = Number(bankRows.reduce((s, b) => s + Number(b.current_balance || 0), 0).toFixed(2));

      const bankAggRows = await prisma.$queryRawUnsafe(`
        SELECT
          COUNT(*)::int as txn_count,
          COALESCE(SUM(t.credit), 0)::numeric(14,2) as total_inward,
          COALESCE(SUM(t.debit), 0)::numeric(14,2) as total_outward,
          COUNT(CASE WHEN COALESCE(g.is_reviewed, false) = false OR COALESCE(g.treatment, 'Unreviewed') = 'Unreviewed' OR COALESCE(g.needs_recheck, false) = true THEN 1 END)::int as needs_review_count,
          COUNT(CASE WHEN COALESCE(g.is_reviewed, false) = true AND COALESCE(g.treatment, 'Unreviewed') <> 'Unreviewed' THEN 1 END)::int as reviewed_count,
          COALESCE(SUM(CASE WHEN COALESCE(g.is_reviewed, false) = true AND g.treatment IN ('Sales receipt', 'Export / Zero-rated receipt (LUT / IGST)') THEN t.credit ELSE 0 END), 0)::numeric(14,2) as sales_receipts_total,
          COALESCE(SUM(CASE WHEN g.treatment IN ('Purchase: ITC to verify', 'Asset / Capital Goods (ITC to verify)', 'Import / BOE IGST (ITC to verify)') THEN COALESCE(g.total_tax, 0) ELSE 0 END), 0)::numeric(14,2) as itc_tax_total
        FROM bank_txn t
        LEFT JOIN bank_txn_gst g ON g.txn_id = t.id
        WHERE t.company_id = $1 AND t.is_deleted = false${stmtDateCond};
      `, ...stmtParams);

      const agg = bankAggRows?.[0] || {};
      const totalInward = Number(agg.total_inward || 0);
      const totalOutward = Number(agg.total_outward || 0);
      bankLedgerSummary = {
        accountCount: bankStatementAccounts.length,
        txnCount: Number(agg.txn_count || 0),
        totalInward,
        totalOutward,
        netCashflow: Number((totalInward - totalOutward).toFixed(2)),
        currentLedgerBalance: Number(bankStatementAccounts.reduce((s, a) => s + a.current_balance, 0).toFixed(2)),
        needsGstReviewCount: Number(agg.needs_review_count || 0),
        reviewedCount: Number(agg.reviewed_count || 0),
        salesReceiptsTotal: Number(agg.sales_receipts_total || 0),
        itcTaxEnteredTotal: Number(agg.itc_tax_total || 0)
      };

      recentBankTxns = await prisma.$queryRawUnsafe(`
        SELECT
          t.id::text as id,
          t.bank_account_id::text as bank_account_id,
          t.txn_date::text as txn_date,
          a.account_name,
          t.description,
          t.remarks,
          t.party_name,
          t.mode,
          t.utr,
          t.debit::numeric(14,2) as debit,
          t.credit::numeric(14,2) as credit,
          t.balance::numeric(14,2) as balance,
          COALESCE(g.treatment, 'Unreviewed') as gst_treatment,
          COALESCE(g.is_reviewed, false) as is_reviewed
        FROM bank_txn t
        JOIN bank_statement_accounts a ON a.id = t.bank_account_id
        LEFT JOIN bank_txn_gst g ON g.txn_id = t.id
        WHERE t.company_id = $1 AND t.is_deleted = false${stmtDateCond}
        ORDER BY t.txn_date DESC, t.sort_order DESC, t.created_at DESC
        LIMIT 8;
      `, ...stmtParams);

      bankMonthlyFlow = await prisma.$queryRawUnsafe(`
        SELECT
          TO_CHAR(t.txn_date, 'YYYY-MM') as month,
          ROUND(COALESCE(SUM(t.credit), 0), 2)::float8 as cash_inflow,
          ROUND(COALESCE(SUM(t.debit), 0), 2)::float8 as cash_outflow,
          COUNT(*)::int as txns
        FROM bank_txn t
        WHERE t.company_id = $1 AND t.is_deleted = false${stmtDateCond}
        GROUP BY TO_CHAR(t.txn_date, 'YYYY-MM')
        ORDER BY month ASC;
      `, ...stmtParams);
    } catch (bankErr) {
      console.warn('[getFinanceDashboard] bank statement metrics skipped:', bankErr.message);
    }

    try {
      const pStats = await prisma.$queryRawUnsafe(`
        SELECT
          COUNT(*)::int as total_parties,
          COUNT(CASE WHEN type IN ('CUSTOMER','BOTH') THEN 1 END)::int as customers,
          COUNT(CASE WHEN type IN ('SUPPLIER','BOTH') THEN 1 END)::int as suppliers
        FROM parties;
      `);
      const lStats = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int as ledger_entries FROM v_party_ledger;`);
      partySummary = {
        totalParties: Number(pStats?.[0]?.total_parties || 0),
        customers: Number(pStats?.[0]?.customers || 0),
        suppliers: Number(pStats?.[0]?.suppliers || 0),
        ledgerEntries: Number(lStats?.[0]?.ledger_entries || 0)
      };
    } catch (partyErr) {
      console.warn('[getFinanceDashboard] party summary skipped:', partyErr.message);
    }

    return res.json({
      success: true,
      data: {
        kpi: {
          totalBilled: Number(kpiRows[0]?.total_billed || 0),
          totalPaid: Number(kpiRows[0]?.total_paid || 0),
          totalAdvance: Number(kpiRows[0]?.total_advance || 0),
          totalOutstanding: Number(kpiRows[0]?.total_outstanding || 0),
          overdueCount: Number(kpiRows[0]?.overdue_count || 0),
          overdueAmount: Number(kpiRows[0]?.overdue_amount || 0),
          netGstPayable: Number(gstRows[0]?.net_gst_payable || 0),
          itcBalance: Number(gstRows[0]?.itc_balance || 0),
          carryForwardItc: Number(gstRows[0]?.carry_forward_itc || 0),
          totalLiquidCash
        },
        splitDirection: splitRows,
        docTypeSummary,
        bankBalances: bankRows,
        recentPayments,
        upcomingDues,
        cashFlowTrend,
        monthlyTrend: trendRows,
        agingBuckets: agingRows,
        expenseShares,
        topSuppliers,
        topCustomers,
        attentionItems,
        bankLedgerSummary,
        bankStatementAccounts,
        recentBankTxns: recentBankTxns.map((r) => ({
          ...r,
          txn_date: String(r.txn_date || '').slice(0, 10),
          debit: Number(r.debit || 0),
          credit: Number(r.credit || 0),
          balance: r.balance !== null && r.balance !== undefined ? Number(r.balance) : null
        })),
        bankMonthlyFlow,
        partySummary
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Get unified documents list with multi-filtering and sorting (parameterized SQL)
 */
const getFinanceDocuments = async (req, res, next) => {
  try {
    const {
      type = 'ALL',
      status = 'ALL',
      fulfilment = 'ALL',
      direction,
      party_id,
      from,
      to,
      search,
      page = 1,
      limit = 25,
      sortBy = 'doc_date',
      sortDir = 'DESC'
    } = req.query;

    const pageNum = Math.max(1, parseInt(page, 10) || 1);
    const limitNum = Math.min(200, Math.max(1, parseInt(limit, 10) || 25));
    const offset = (pageNum - 1) * limitNum;

    const conditions = ['1=1'];
    const params = [];
    let pIdx = 1;

    // Non-type filters (shared with per-tab counts)
    if (direction && ['PAYABLE', 'RECEIVABLE'].includes(String(direction).toUpperCase())) {
      conditions.push(`direction = $${pIdx}`);
      params.push(String(direction).toUpperCase());
      pIdx += 1;
    }
    if (status && String(status).toUpperCase() !== 'ALL') {
      const st = String(status).toUpperCase();
      if (st === 'OVERDUE') {
        conditions.push(`is_overdue = true`);
      } else {
        conditions.push(`payment_status = $${pIdx}`);
        params.push(st);
        pIdx += 1;
      }
    }
    if (fulfilment && String(fulfilment).toUpperCase() !== 'ALL') {
      conditions.push(`UPPER(COALESCE(fulfilment_status, '')) = $${pIdx}`);
      params.push(String(fulfilment).toUpperCase());
      pIdx += 1;
    }
    if (party_id && String(party_id).trim()) {
      const pv = String(party_id).trim();
      conditions.push(`(party_id = $${pIdx} OR LOWER(TRIM(party_name)) = LOWER(TRIM($${pIdx})))`);
      params.push(pv);
      pIdx += 1;
    }
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(String(from).trim())) {
      conditions.push(`doc_date >= $${pIdx}::date`);
      params.push(String(from).trim());
      pIdx += 1;
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(String(to).trim())) {
      conditions.push(`doc_date <= $${pIdx}::date`);
      params.push(String(to).trim());
      pIdx += 1;
    }
    if (search && String(search).trim()) {
      const trimmedQ = String(search).trim();
      const q = `%${trimmedQ}%`;
      const compactQ = `%${compactNormalize(trimmedQ)}%`;
      conditions.push(`(
        doc_no ILIKE $${pIdx} OR
        party_name ILIKE $${pIdx} OR
        doc_type ILIKE $${pIdx} OR
        REGEXP_REPLACE(LOWER(COALESCE(doc_no, '') || ' ' || COALESCE(party_name, '') || ' ' || COALESCE(doc_type, '')), '[^a-z0-9]+', '', 'g') LIKE $${pIdx + 1}
      )`);
      params.push(q, compactQ);
      pIdx += 2;
    }

    const baseWhereClause = conditions.join(' AND ');
    const fullConditions = [...conditions];
    const fullParams = [...params];
    const normalizedTypeFilter = String(type || 'ALL').toUpperCase() === 'SALES_ORDER'
      ? 'SALES_INVOICE'
      : String(type || 'ALL').toUpperCase();
    if (normalizedTypeFilter && normalizedTypeFilter !== 'ALL') {
      fullConditions.push(`doc_type = $${pIdx}`);
      fullParams.push(normalizedTypeFilter);
    }
    const whereClause = fullConditions.join(' AND ');

    // Per-tab document counts under current non-type filters
    const tabCountRows = await prisma.$queryRawUnsafe(`
      SELECT doc_type, COUNT(*)::int as cnt
      FROM v_finance_documents
      WHERE ${baseWhereClause}
      GROUP BY doc_type;
    `, ...params);
    const typeCounts = { ALL: 0 };
    tabCountRows.forEach((r) => {
      typeCounts[r.doc_type] = Number(r.cnt || 0);
      typeCounts.ALL += Number(r.cnt || 0);
    });

    // Total Count & Summary
    const summaryRows = await prisma.$queryRawUnsafe(`
      SELECT 
        COUNT(*)::int as total,
        COUNT(CASE WHEN is_overdue THEN 1 END)::int as overdue_count,
        COALESCE(SUM(subtotal), 0)::numeric(14,2) as total_subtotal,
        COALESCE(SUM(tax_cgst + tax_sgst + tax_igst), 0)::numeric(14,2) as total_tax,
        COALESCE(SUM(grand_total), 0)::numeric(14,2) as total_grand,
        COALESCE(SUM(paid_amount), 0)::numeric(14,2) as total_paid,
        COALESCE(SUM(advance_amount), 0)::numeric(14,2) as total_advance,
        COALESCE(SUM(balance), 0)::numeric(14,2) as total_balance
      FROM v_finance_documents
      WHERE ${whereClause};
    `, ...fullParams);

    let total = summaryRows[0]?.total || 0;

    // Sort SQL mapping across all columns
    const SORT_SQL_MAP = {
      doc_date: 'doc_date',
      due_date: 'due_date',
      doc_no: 'doc_no',
      party_name: 'party_name',
      subtotal: 'subtotal',
      gst: '(tax_cgst + tax_sgst + tax_igst)',
      grand_total: 'grand_total',
      paid_amount: 'paid_amount',
      balance: 'balance',
      payment_status: 'payment_status',
      fulfilment_status: 'fulfilment_status',
      overdue_days: 'overdue_days'
    };
    const resolvedSortSql = SORT_SQL_MAP[sortBy] || 'doc_date';
    const resolvedDir = String(sortDir).toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

    let rows = await prisma.$queryRawUnsafe(`
      SELECT *
      FROM v_finance_documents
      WHERE ${whereClause}
      ORDER BY ${resolvedSortSql} ${resolvedDir} NULLS LAST, doc_id DESC
      LIMIT ${limitNum} OFFSET ${offset};
    `, ...fullParams);

    let effectiveSummary = summaryRows[0];

    // Typo-tolerant spelling mistake fallback when SQL ILIKE / compact returns 0 rows
    if (total === 0 && search && String(search).trim()) {
      const nonSearchConds = ['1=1'];
      const nonSearchParams = [];
      let nsIdx = 1;
      if (direction && ['PAYABLE', 'RECEIVABLE'].includes(String(direction).toUpperCase())) {
        nonSearchConds.push(`direction = $${nsIdx}`);
        nonSearchParams.push(String(direction).toUpperCase());
        nsIdx += 1;
      }
      if (status && String(status).toUpperCase() !== 'ALL') {
        const st = String(status).toUpperCase();
        if (st === 'OVERDUE') nonSearchConds.push(`is_overdue = true`);
        else {
          nonSearchConds.push(`payment_status = $${nsIdx}`);
          nonSearchParams.push(st);
          nsIdx += 1;
        }
      }
      if (fulfilment && String(fulfilment).toUpperCase() !== 'ALL') {
        nonSearchConds.push(`UPPER(COALESCE(fulfilment_status, '')) = $${nsIdx}`);
        nonSearchParams.push(String(fulfilment).toUpperCase());
        nsIdx += 1;
      }
      if (party_id && String(party_id).trim()) {
        const pv = String(party_id).trim();
        nonSearchConds.push(`(party_id = $${nsIdx} OR LOWER(TRIM(party_name)) = LOWER(TRIM($${nsIdx})))`);
        nonSearchParams.push(pv);
        nsIdx += 1;
      }
      if (from && /^\d{4}-\d{2}-\d{2}$/.test(String(from).trim())) {
        nonSearchConds.push(`doc_date >= $${nsIdx}::date`);
        nonSearchParams.push(String(from).trim());
        nsIdx += 1;
      }
      if (to && /^\d{4}-\d{2}-\d{2}$/.test(String(to).trim())) {
        nonSearchConds.push(`doc_date <= $${nsIdx}::date`);
        nonSearchParams.push(String(to).trim());
        nsIdx += 1;
      }
      if (normalizedTypeFilter && normalizedTypeFilter !== 'ALL') {
        nonSearchConds.push(`doc_type = $${nsIdx}`);
        nonSearchParams.push(normalizedTypeFilter);
      }

      const candidateDocs = await prisma.$queryRawUnsafe(`
        SELECT *
        FROM v_finance_documents
        WHERE ${nonSearchConds.join(' AND ')}
        ORDER BY ${resolvedSortSql} ${resolvedDir} NULLS LAST, doc_id DESC
        LIMIT 1000;
      `, ...nonSearchParams);

      const fuzzyDocs = filterAndRankFuzzy(candidateDocs, search, (d) => [
        d.doc_no,
        d.party_name,
        d.doc_type,
        d.grand_total,
        d.balance
      ]);
      total = fuzzyDocs.length;
      rows = fuzzyDocs.slice(offset, offset + limitNum);
      effectiveSummary = fuzzyDocs.reduce(
        (acc, d) => {
          acc.overdue_count += d.is_overdue ? 1 : 0;
          acc.total_subtotal += Number(d.subtotal || 0);
          acc.total_tax += Number(d.tax_cgst || 0) + Number(d.tax_sgst || 0) + Number(d.tax_igst || 0);
          acc.total_grand += Number(d.grand_total || 0);
          acc.total_paid += Number(d.paid_amount || 0);
          acc.total_advance += Number(d.advance_amount || 0);
          acc.total_balance += Number(d.balance || 0);
          return acc;
        },
        { overdue_count: 0, total_subtotal: 0, total_tax: 0, total_grand: 0, total_paid: 0, total_advance: 0, total_balance: 0 }
      );
    }

    return res.json({
      success: true,
      data: rows,
      typeCounts,
      summary: {
        totalCount: total,
        overdueCount: Number(effectiveSummary?.overdue_count || 0),
        totalBilled: Number(effectiveSummary?.total_grand || 0),
        totalSubtotal: Number(effectiveSummary?.total_subtotal || 0),
        totalTax: Number(effectiveSummary?.total_tax || 0),
        totalPaid: Number(effectiveSummary?.total_paid || 0),
        totalAdvance: Number(effectiveSummary?.total_advance || 0),
        totalBalance: Number(effectiveSummary?.total_balance || 0)
      },
      meta: {
        total,
        page: pageNum,
        limit: limitNum,
        totalPages: Math.max(1, Math.ceil(total / limitNum))
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Get single document detail with line items, tax split, payments, and timeline
 */
const getFinanceDocumentDetail = async (req, res, next) => {
  try {
    const { type, id } = req.params;
    const rawType = String(type || '').toUpperCase();
    const docType = rawType === 'SALES_ORDER' ? 'SALES_INVOICE' : rawType;

    const docHeaderRows = await prisma.$queryRawUnsafe(`
      SELECT * FROM v_finance_documents 
      WHERE doc_type = $1 AND doc_id = $2 LIMIT 1;
    `, docType, id);

    if (!docHeaderRows || docHeaderRows.length === 0) {
      return res.status(404).json({ success: false, error: 'Document not found' });
    }

    const header = docHeaderRows[0];
    let lineItems = [];
    let linkedTimeline = [];

    // Fetch line items based on document type
    if (docType === 'PURCHASE_ORDER') {
      const po = await prisma.rawMaterialPO.findUnique({
        where: { id },
        include: { supplier: true }
      });
      lineItems = Array.isArray(po?.items) ? po.items : [];
      linkedTimeline = [
        { title: 'PO Issued', date: po?.createdAt, status: 'Completed', details: `PO #${po?.referenceNo}` },
        { title: 'GRN Receipt', date: po?.createdAt, status: header.fulfilment_status === 'COMPLETE' ? 'Completed' : 'Pending', details: `${po?.totalReceivedQty || 0} received` },
        { title: 'Payment Settlement', date: po?.paymentDate, status: header.payment_status === 'PAID' ? 'Completed' : 'In Progress', details: `Paid ₹${header.paid_amount} / ₹${header.grand_total}` }
      ];
    } else if (docType === 'ASSET_PO') {
      const apo = await prisma.assetPO.findUnique({
        where: { id },
        include: { items: true }
      });
      lineItems = apo?.items || [];
      linkedTimeline = [
        { title: 'Asset PO Created', date: apo?.createdAt, status: 'Completed', details: `PO #${apo?.poNo}` },
        { title: 'Delivery & Inspection', date: apo?.deliveryDate, status: header.document_status === 'Closed' ? 'Completed' : 'Pending', details: apo?.status },
        { title: 'Asset Capitalization', date: apo?.updatedAt, status: header.document_status === 'Closed' ? 'Completed' : 'Pending', details: `Commissioning Complete` }
      ];
    } else if (docType === 'ASSET_AP_INVOICE') {
      const inv = await prisma.assetAPInvoice.findUnique({
        where: { id },
        include: { items: true }
      });
      lineItems = inv?.items || [];
      linkedTimeline = [
        { title: 'Asset AP Invoice Booked', date: inv?.vendorInvoiceDate || inv?.postingDate, status: 'Completed', details: `${inv?.vendorInvoiceNo || inv?.invoiceNo}` },
        { title: 'Payment Settlement', date: inv?.paymentDate, status: header.payment_status === 'PAID' ? 'Completed' : (header.payment_status === 'PARTIALLY_PAID' ? 'In Progress' : 'Pending'), details: `Paid ₹${header.paid_amount} / ₹${header.grand_total}` }
      ];
    } else if (docType === 'SALES_INVOICE') {
      const inv = await prisma.customerOrder.findUnique({
        where: { id },
        include: { items: { include: { product: true } }, customer: true }
      });
      lineItems = inv?.items || [];
      linkedTimeline = [
        { title: `${inv?.type === 'POS' ? 'POS Bill' : 'Tax Invoice'} Issued`, date: inv?.createdAt, status: 'Completed', details: `${inv?.type || 'Invoice'} #${inv?.docNo || inv?.referenceNo}` },
        { title: 'Fulfilment & Dispatch', date: inv?.createdAt, status: header.fulfilment_status === 'COMPLETE' ? 'Completed' : 'Pending', details: inv?.status },
        { title: 'Payment Settlement', date: inv?.dueDate, status: header.payment_status === 'PAID' ? 'Completed' : 'Pending', details: `Paid ₹${header.paid_amount} / ₹${header.grand_total}` }
      ];
    } else if (docType === 'EXPENSE') {
      const exp = await prisma.expense.findUnique({
        where: { id },
        include: { expenseCategory: true }
      });
      lineItems = [{
        name: exp?.title || exp?.category,
        category: exp?.category,
        taxable: exp?.taxableAmount || exp?.amount,
        gstRate: exp?.gstPercentage,
        total: exp?.totalAmount
      }];
      linkedTimeline = [
        { title: 'Expense Incurred', date: exp?.date, status: 'Completed', details: exp?.expenseNumber },
        { title: 'Accounting Verification', date: exp?.createdAt, status: 'Completed', details: exp?.paymentMode }
      ];
    }

    // Fetch payment allocations and payment transactions
    const legacyDocType = docType === 'SALES_INVOICE' ? 'SALES_ORDER' : docType;
    const paymentAllocations = await prisma.$queryRawUnsafe(`
      SELECT 
        pa.id as allocation_id,
        pa.amount as allocated_amount,
        pa.kind as allocation_kind,
        pa.created_at as allocated_at,
        p.id as payment_id,
        p.payment_no,
        p.pay_date,
        p.mode as payment_mode,
        p.reference_no,
        p.notes,
        p.is_reversed,
        b.name as account_name
      FROM payment_allocations pa
      JOIN payments p ON p.id = pa.payment_id
      LEFT JOIN bank_accounts b ON b.id = p.bank_account_id
      WHERE pa.doc_type IN ($1, $2) AND pa.doc_id = $3
      ORDER BY p.pay_date DESC, pa.id DESC;
    `, docType, legacyDocType, id);

    return res.json({
      success: true,
      data: {
        header,
        lineItems,
        paymentAllocations,
        linkedTimeline
      }
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Get Party Ledger with running balance (parameterized SQL & period opening balance)
 */
const getPartyLedger = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { from, to } = req.query;

    const partyRows = await prisma.$queryRawUnsafe(`
      SELECT id, name, type, gstin, state_code, phone, email, address, opening_balance, opening_balance_type, credit_days, credit_limit
      FROM parties WHERE id = $1 LIMIT 1;
    `, id);

    if (!partyRows || partyRows.length === 0) {
      return res.status(404).json({ success: false, error: 'Party not found' });
    }

    const party = partyRows[0];
    const baseOpening = party.opening_balance_type === 'CR'
      ? -Number(party.opening_balance || 0)
      : Number(party.opening_balance || 0);

    // Compute transactions prior to `from` date so period opening balance reflects carried balance accurately
    let priorDelta = 0;
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(String(from).trim())) {
      const priorRows = await prisma.$queryRawUnsafe(`
        SELECT COALESCE(SUM(debit), 0)::numeric as dr, COALESCE(SUM(credit), 0)::numeric as cr
        FROM v_party_ledger
        WHERE party_id = $1 AND txn_date < $2::date;
      `, id, String(from).trim());
      if (priorRows?.[0]) {
        priorDelta = Number(priorRows[0].dr || 0) - Number(priorRows[0].cr || 0);
      }
    }

    const conditions = ['party_id = $1'];
    const params = [id];
    let pIdx = 2;
    if (from && /^\d{4}-\d{2}-\d{2}$/.test(String(from).trim())) {
      conditions.push(`txn_date >= $${pIdx}::date`);
      params.push(String(from).trim());
      pIdx += 1;
    }
    if (to && /^\d{4}-\d{2}-\d{2}$/.test(String(to).trim())) {
      conditions.push(`txn_date <= $${pIdx}::date`);
      params.push(String(to).trim());
      pIdx += 1;
    }

    const txns = await prisma.$queryRawUnsafe(`
      SELECT
        l.txn_date,
        l.ref_no,
        l.txn_type,
        l.description,
        l.debit,
        l.credit,
        d.doc_id
      FROM v_party_ledger l
      LEFT JOIN LATERAL (
        SELECT doc_id
        FROM v_finance_documents vf
        WHERE vf.doc_no = l.ref_no AND vf.doc_type = l.txn_type
        LIMIT 1
      ) d ON l.txn_type <> 'PAYMENT'
      WHERE ${conditions.map((c) => `l.${c}`).join(' AND ')}
      ORDER BY l.txn_date ASC, l.ref_no ASC;
    `, ...params);

    const periodOpening = Number((baseOpening + priorDelta).toFixed(2));
    let running = periodOpening;
    let totalDebit = 0;
    let totalCredit = 0;

    const ledger = txns.map((t) => {
      const dr = Number(t.debit) || 0;
      const cr = Number(t.credit) || 0;
      totalDebit += dr;
      totalCredit += cr;
      running += (dr - cr);
      return {
        ...t,
        txn_date: t.txn_date instanceof Date ? t.txn_date.toISOString().slice(0, 10) : String(t.txn_date || '').slice(0, 10),
        debit: dr,
        credit: cr,
        running_balance: Number(running.toFixed(2))
      };
    });

    return res.json({
      success: true,
      party: {
        ...party,
        opening_balance: Number(party.opening_balance || 0),
        credit_days: Number(party.credit_days || 0),
        credit_limit: Number(party.credit_limit || 0)
      },
      openingBalance: periodOpening,
      baseOpeningBalance: Number(baseOpening.toFixed(2)),
      totalDebit: Number(totalDebit.toFixed(2)),
      totalCredit: Number(totalCredit.toFixed(2)),
      closingBalance: Number(running.toFixed(2)),
      ledger
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Get Aging Matrix Report (enriched with party contact metadata + summary totals)
 */
const getAgingReport = async (req, res, next) => {
  try {
    const { direction = 'PAYABLE' } = req.query;
    const isPayable = direction.toUpperCase() === 'PAYABLE';
    const viewName = isPayable ? 'v_aging_payables' : 'v_aging_receivables';

    const rows = await prisma.$queryRawUnsafe(`
      SELECT
        a.*,
        p.id as party_id,
        p.type as party_type,
        p.gstin,
        p.phone,
        p.email,
        p.credit_days,
        p.credit_limit
      FROM ${viewName} a
      LEFT JOIN LATERAL (
        SELECT id, type, gstin, phone, email, credit_days, credit_limit
        FROM parties pt
        WHERE LOWER(TRIM(pt.name)) = LOWER(TRIM(a.party_name))
        ORDER BY pt.created_at DESC NULLS LAST
        LIMIT 1
      ) p ON true
      ORDER BY a.total_outstanding DESC;
    `);

    const formatted = rows.map((r) => ({
      ...r,
      total_outstanding: Number(r.total_outstanding || 0),
      current_due: Number(r.current_due || 0),
      bucket_0_30: Number(r.bucket_0_30 || 0),
      bucket_31_60: Number(r.bucket_31_60 || 0),
      bucket_61_90: Number(r.bucket_61_90 || 0),
      bucket_90_plus: Number(r.bucket_90_plus || 0),
      credit_days: r.credit_days !== null && r.credit_days !== undefined ? Number(r.credit_days) : null,
      credit_limit: r.credit_limit !== null && r.credit_limit !== undefined ? Number(r.credit_limit) : null
    }));

    const summary = formatted.reduce(
      (acc, r) => {
        acc.totalOutstanding += r.total_outstanding;
        acc.currentDue += r.current_due;
        acc.bucket0_30 += r.bucket_0_30;
        acc.bucket31_60 += r.bucket_31_60;
        acc.bucket61_90 += r.bucket_61_90;
        acc.bucket90Plus += r.bucket_90_plus;
        return acc;
      },
      { totalOutstanding: 0, currentDue: 0, bucket0_30: 0, bucket31_60: 0, bucket61_90: 0, bucket90Plus: 0 }
    );

    return res.json({
      success: true,
      direction: direction.toUpperCase(),
      summary,
      data: formatted
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Get GST Monthly Register
 */
const getGstRegister = async (req, res, next) => {
  try {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT * FROM v_gst_register;
    `);

    return res.json({
      success: true,
      data: rows
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Get Cash & Bank Book Transactions
 */
const getCashBankBook = async (req, res, next) => {
  try {
    const { account_id, from, to } = req.query;
    let conditions = ['1=1'];
    if (account_id) conditions.push(`bank_account_id = ${Number(account_id)}`);
    if (from) conditions.push(`pay_date >= '${from}'::date`);
    if (to) conditions.push(`pay_date <= '${to}'::date`);

    const whereClause = conditions.join(' AND ');

    const rows = await prisma.$queryRawUnsafe(`
      SELECT * FROM v_cash_bank_book
      WHERE ${whereClause}
      ORDER BY pay_date DESC, created_at DESC;
    `);

    return res.json({
      success: true,
      data: rows
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Get Quotations Pipeline (Excluded from balance sheet)
 */
const getQuotationPipeline = async (req, res, next) => {
  try {
    const rows = await prisma.$queryRawUnsafe(`
      SELECT * FROM v_quotation_pipeline ORDER BY created_at DESC;
    `);

    return res.json({
      success: true,
      data: rows
    });
  } catch (err) {
    next(err);
  }
};

/**
 * Get list of Parties enriched with ledger activity, balance & searchable bill refs/names
 */
const getPartiesList = async (req, res, next) => {
  try {
    const { type } = req.query;
    const params = [];
    let whereSql = '';
    if (type) {
      params.push(String(type).trim().toUpperCase());
      whereSql = `WHERE p.type = $1 OR p.type = 'BOTH'`;
    }

    const rows = await prisma.$queryRawUnsafe(`
      SELECT
        p.id,
        p.name,
        p.type,
        p.gstin,
        p.state_code,
        p.phone,
        p.email,
        p.address,
        COALESCE(p.credit_days, 0)::int as credit_days,
        COALESCE(p.credit_limit, 0)::numeric as credit_limit,
        COALESCE(p.opening_balance, 0)::numeric as opening_balance,
        COALESCE(p.opening_balance_type, 'DR') as opening_balance_type,
        COALESCE(l.txns_count, 0)::int as txns_count,
        COALESCE(l.total_debit, 0)::numeric as total_debit,
        COALESCE(l.total_credit, 0)::numeric as total_credit,
        COALESCE(l.bill_refs, ARRAY[]::text[]) as bill_refs,
        COALESCE(l.bill_descriptions, '') as bill_descriptions,
        l.last_txn_date::text as last_txn_date
      FROM parties p
      LEFT JOIN (
        SELECT
          party_id,
          COUNT(*)::int as txns_count,
          COALESCE(SUM(debit), 0)::numeric as total_debit,
          COALESCE(SUM(credit), 0)::numeric as total_credit,
          MAX(txn_date) as last_txn_date,
          ARRAY_REMOVE(ARRAY_AGG(DISTINCT NULLIF(TRIM(ref_no), '')), NULL) as bill_refs,
          STRING_AGG(DISTINCT NULLIF(TRIM(description), ''), ' | ') as bill_descriptions
        FROM v_party_ledger
        GROUP BY party_id
      ) l ON l.party_id = p.id
      ${whereSql}
      ORDER BY COALESCE(l.txns_count, 0) DESC, p.name ASC;
    `, ...params);

    const enriched = rows.map((r) => {
      const opening = r.opening_balance_type === 'CR'
        ? -Number(r.opening_balance || 0)
        : Number(r.opening_balance || 0);
      const totalDebit = Number(r.total_debit || 0);
      const totalCredit = Number(r.total_credit || 0);
      const closingBalance = Number((opening + totalDebit - totalCredit).toFixed(2));
      return {
        ...r,
        opening_balance: Number(r.opening_balance || 0),
        credit_limit: Number(r.credit_limit || 0),
        total_debit: totalDebit,
        total_credit: totalCredit,
        closing_balance: closingBalance,
        bill_refs: Array.isArray(r.bill_refs) ? r.bill_refs : []
      };
    });

    return res.json({
      success: true,
      data: enriched
    });
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getNextExpenseNumber,
  createExpense,
  createBulkExpenses,
  deleteBulkExpenses,
  getExpenses,
  updateExpense,
  deleteExpense,
  getExpensesSummary,
  uploadExpenseAttachments,
  removeExpenseAttachmentFile,
  // New Finance & Accounting API
  getFinanceDashboard,
  getFinanceDocuments,
  getFinanceDocumentDetail,
  getPartyLedger,
  getAgingReport,
  getGstRegister,
  getCashBankBook,
  getQuotationPipeline,
  getPartiesList
};

