const express = require('express');
const { z } = require('zod');
const multer = require('multer');
const XLSX = require('xlsx');
const prisma = require('../../database/prisma');
const authenticateToken = require('../../middlewares/auth.middleware');
const roleMiddleware = require('../../middlewares/role.middleware');
const { emitActivityNotification } = require('../../utils/auditAndNotify');
const { filterAndRankFuzzy } = require('../../utils/smartFuzzyMatch');
const {
  resolveProductStockSummary,
  resolveLowStockProducts,
  resolveProductStockMovements,
  resolveProductStockHistory,
  resolveProductInOutStock
} = require('./services/productStockQuery.service');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

const router = express.Router();

const cache = {};
const CACHE_TTL = 3000; // 3 seconds cache
const activeRequests = {};

const cacheMiddleware = (req, res, next) => {
  if (req.method !== 'GET') {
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

// Helper to calculate next auto-sequence product code strictly in FP-XXXXXX series
const getNextProductCode = async (client = prisma) => {
  try {
    const result = await client.$queryRaw`
      SELECT SUBSTRING(code FROM '^FP-([0-9]+)$')::integer AS num
      FROM products
      WHERE code ~ '^FP-[0-9]+$'
      ORDER BY num DESC
      LIMIT 1
    `;
    const maxNum = Array.isArray(result) && result.length > 0 && result[0].num != null
      ? Number(result[0].num)
      : 0;
    return `FP-${String(maxNum + 1).padStart(6, '0')}`;
  } catch (err) {
    const products = await client.finishedProduct.findMany({
      where: { code: { startsWith: 'FP-' } },
      select: { code: true }
    });
    let maxNum = 0;
    for (const p of products) {
      const match = p.code && p.code.match(/^FP-(\d+)$/);
      if (match) {
        const val = parseInt(match[1], 10);
        if (!isNaN(val) && val > maxNum) {
          maxNum = val;
        }
      }
    }
    return `FP-${String(maxNum + 1).padStart(6, '0')}`;
  }
};

// Helper to generate unique product code (FP-XXXXXX) with transaction lock
const generateProductCode = async (tx) => {
  try {
    const result = await tx.$queryRaw`
      SELECT SUBSTRING(code FROM '^FP-([0-9]+)$')::integer AS num
      FROM products
      WHERE code ~ '^FP-[0-9]+$'
      ORDER BY num DESC
      LIMIT 1
      FOR UPDATE
    `;
    const maxNum = Array.isArray(result) && result.length > 0 && result[0].num != null
      ? Number(result[0].num)
      : 0;
    return `FP-${String(maxNum + 1).padStart(6, '0')}`;
  } catch (err) {
    const products = await tx.finishedProduct.findMany({
      where: { code: { startsWith: 'FP-' } },
      select: { code: true }
    });
    let maxNum = 0;
    for (const p of products) {
      const match = p.code && p.code.match(/^FP-(\d+)$/);
      if (match) {
        const val = parseInt(match[1], 10);
        if (!isNaN(val) && val > maxNum) {
          maxNum = val;
        }
      }
    }
    return `FP-${String(maxNum + 1).padStart(6, '0')}`;
  }
};

const isUuid = (value) => {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
};

const resolveUomId = async (tx, value) => {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (isUuid(trimmed)) {
    const existing = await tx.uOM.findUnique({ where: { id: trimmed } });
    if (existing) return existing.id;
  }

  const normalized = trimmed.toLowerCase();
  const existingUom = await tx.uOM.findFirst({
    where: {
      isActive: true,
      OR: [
        { abbreviation: { equals: normalized, mode: 'insensitive' } },
        { name: { equals: normalized, mode: 'insensitive' } }
      ]
    }
  });

  if (existingUom) return existingUom.id;

  const newUom = await tx.uOM.create({
    data: {
      name: trimmed,
      abbreviation: trimmed,
      isActive: true
    }
  });

  return newUom.id;
};

const resolveStageId = async (tx, value) => {
  const trimmed = (value || '').trim();
  if (!trimmed) return null;

  if (isUuid(trimmed)) {
    const existing = await tx.productionStageMaster.findUnique({ where: { id: trimmed } });
    if (existing) return existing.id;
  }

  const existingByName = await tx.productionStageMaster.findFirst({
    where: {
      name: { equals: trimmed, mode: 'insensitive' }
    }
  });

  if (existingByName) return existingByName.id;

  const newStage = await tx.productionStageMaster.create({
    data: {
      name: trimmed,
      description: `Production stage: ${trimmed}`,
      isActive: true
    }
  });

  return newStage.id;
};

// Handler for master dropdowns and form metadata
const getProductMastersHandler = async (req, res, next) => {
  try {
    let categories = [];
    try {
      categories = await prisma.productCategory.findMany({
        where: { status: 'ACTIVE' },
        include: {
          _count: { select: { finishedProducts: true } }
        },
        orderBy: { name: 'asc' }
      });
    } catch (catErr) {
      categories = await prisma.productCategory.findMany({
        where: { status: 'ACTIVE' },
        orderBy: { name: 'asc' }
      });
    }

    const units = await prisma.uOM.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' }
    });

    let stages = await prisma.productionStageMaster.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' }
    });

    if (stages.length === 0) {
      await prisma.productionStageMaster.createMany({
        data: [
          { name: 'Pasteurization', description: 'Thermal processing for food safety', isActive: true },
          { name: 'Ageing', description: 'Aging mix at cold temperature', isActive: true },
          { name: 'VAT', description: 'Aging/Holding VAT tank processing', isActive: true },
          { name: 'Mixing', description: 'Blending and emulsifying raw materials', isActive: true },
          { name: 'CF - Cont. Freezer', description: 'Continuous freezer processing', isActive: true },
          { name: 'BF - Bath Freezer', description: 'Brine bath freezer processing', isActive: true },
          { name: 'CM - Candy Machine', description: 'Automated candy/stick molding machine', isActive: true },
          { name: 'Manual Weight', description: 'Manual weighing and portion verification', isActive: true },
          { name: 'HT - Hardening Tunner', description: 'Hardening tunnel blast freezing', isActive: true },
          { name: 'PACKING', description: 'Primary and secondary packaging', isActive: true },
          { name: 'LABLE AND PRINTING', description: 'Batch coding, labeling and printing', isActive: true },
          { name: 'Freezing', description: 'Solidification and sub-zero chilling', isActive: true },
          { name: 'QC', description: 'Quality control, sensory and lab inspection', isActive: true },
          { name: 'Storage', description: 'Cold room pallet storage & inventory intake', isActive: true }
        ]
      });
      stages = await prisma.productionStageMaster.findMany({
        where: { isActive: true },
        orderBy: { name: 'asc' }
      });
    }

    const nonInventoryItems = await prisma.nonInventoryItem.findMany({
      orderBy: { name: 'asc' }
    });

    // Approved raw materials for formulation
    const rawMaterials = await prisma.rawMaterial.findMany({
      include: { category: true, uoms: true },
      orderBy: { name: 'asc' }
    });

    // Users for responsible persons dropdown
    const users = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, name: true, role: true }
    });

    // Subcategories with their category and base templates (with resilient fallback)
    let subcategories = [];
    try {
      subcategories = await prisma.productSubcategory.findMany({
        where: { status: 'ACTIVE' },
        include: {
          _count: { select: { products: true } },
          category: { select: { id: true, name: true, code: true } },
          defaultUom: { select: { id: true, name: true, abbreviation: true } },
          baseTemplates: {
            select: { id: true, name: true, wastagePercent: true, overheadPercent: true }
          },
          specTemplate: {
            include: {
              fields: {
                orderBy: [{ section: 'asc' }, { displayOrder: 'asc' }]
              }
            }
          }
        },
        orderBy: [{ category: { name: 'asc' } }, { name: 'asc' }]
      });
    } catch (subErr) {
      try {
        const prods = await prisma.finishedProduct.findMany({
          where: { deletedAt: null },
          select: { categoryId: true, specifications: true },
          take: 500
        });
        const subMap = new Map();
        prods.forEach(p => {
          const catName = p.specifications?.category;
          if (catName && !subMap.has(catName)) {
            subMap.set(catName, {
              id: catName,
              name: catName,
              categoryId: p.categoryId,
              code: catName.substring(0, 3).toUpperCase(),
              _count: { products: 1 },
              category: categories.find(c => c.id === p.categoryId) || null
            });
          }
        });
        subcategories = Array.from(subMap.values());
      } catch (e) {
        subcategories = [];
      }
    }

    res.json({ categories, subcategories, units, stages, nonInventoryItems, rawMaterials, users });
  } catch (error) {
    next(error);
  }
};

// GET /api/products/masters - Fetch all metadata for master dropdowns
router.get('/masters', authenticateToken, getProductMastersHandler);

// GET /api/products/form-metadata - Alias for master dropdowns
router.get('/form-metadata', authenticateToken, getProductMastersHandler);

// GET /api/products/search - Fast lookup for billing & POS
router.get('/search', authenticateToken, async (req, res, next) => {
  try {
    const q = (req.query.q || '').trim();
    const limit = Math.min(parseInt(req.query.limit || '300', 10), 1000);

    const productInclude = {
      category: { select: { id: true, name: true } },
      subcategory: { select: { id: true, name: true, code: true } },
      unit: { select: { id: true, name: true, abbreviation: true } },
      stockLevels: { select: { minLevel: true, maxLevel: true, reorderPoint: true } },
      stages: {
        include: { stage: { select: { id: true, name: true, description: true } } },
        orderBy: { sortOrder: 'asc' }
      }
    };

    let products;
    if (!q) {
      products = await prisma.finishedProduct.findMany({
        where: { deletedAt: null },
        take: limit,
        include: productInclude,
        orderBy: { name: 'asc' }
      });
    } else {
      const [exactMatches, candidates] = await Promise.all([
        prisma.finishedProduct.findMany({
          where: {
            deletedAt: null,
            OR: [
              { name: { contains: q, mode: 'insensitive' } },
              { code: { contains: q, mode: 'insensitive' } },
              { category: { name: { contains: q, mode: 'insensitive' } } }
            ]
          },
          take: limit,
          include: productInclude,
          orderBy: { name: 'asc' }
        }),
        prisma.finishedProduct.findMany({
          where: { deletedAt: null },
          take: Math.max(limit, 1000),
          include: productInclude,
          orderBy: { name: 'asc' }
        })
      ]);

      const seen = new Set();
      const merged = [];
      for (const p of [...exactMatches, ...candidates]) {
        if (p && !seen.has(p.id)) {
          seen.add(p.id);
          merged.push(p);
        }
      }

      products = filterAndRankFuzzy(merged, q, (p) => [
        p.name,
        p.code,
        p.category?.name,
        p.subcategory?.name,
        p.hsnCode
      ]).slice(0, limit);
    }

    const productIds = products.map(p => p.id);
    const [batches, movements] = await Promise.all([
      prisma.productionBatchNew.findMany({
        where: {
          productId: { in: productIds },
          status: { in: ['Completed', 'qc_passed'] },
          remainingQty: { gt: 0 },
          deletedAt: null
        },
        orderBy: { expiryDate: 'asc' },
        select: {
          id: true,
          productId: true,
          batchNo: true,
          referenceNo: true,
          remainingQty: true,
          expiryDate: true
        }
      }),
      prisma.productStockMovement.findMany({
        where: { productId: { in: productIds } },
        select: {
          productId: true,
          quantity: true,
          direction: true
        }
      })
    ]);

    const batchMap = {};
    const lotCoveredBatchProduct = new Set();

    // Multi-Day / Multi-Product Sellable Stock Lots (includes Day 1 pushed lots while Day 2 runs)
    if (productIds.length > 0) {
      try {
        const sellableLots = await prisma.$queryRawUnsafe(`
          SELECT l.id AS lot_id, l.batch_id, l.product_id, l.product_batch_no, l.product_serial_no,
                 l.reference_no, l.remaining_qty, l.expiry_date, l.day_no
          FROM finished_product_stock_lots l
          LEFT JOIN production_batches pb ON pb.id = l.batch_id
          WHERE l.product_id = ANY($1::text[])
            AND l.is_sellable = TRUE
            AND l.remaining_qty > 0
            AND pb.deleted_at IS NULL
          ORDER BY l.expiry_date ASC NULLS LAST, l.created_at ASC;
        `, productIds);

        for (const l of sellableLots || []) {
          if (!batchMap[l.product_id]) batchMap[l.product_id] = [];
          lotCoveredBatchProduct.add(`${l.batch_id}::${l.product_id}`);
          batchMap[l.product_id].push({
            id: l.batch_id,
            lotId: l.lot_id,
            productId: l.product_id,
            batchNo: l.product_batch_no,
            productSerialNo: l.product_serial_no,
            referenceNo: l.reference_no,
            dayNo: Number(l.day_no || 1),
            remainingQty: l.remaining_qty,
            expiryDate: l.expiry_date
          });
        }
      } catch (_) {}
    }

    batches.forEach(b => {
      if (lotCoveredBatchProduct.has(`${b.id}::${b.productId}`)) return;
      if (!batchMap[b.productId]) batchMap[b.productId] = [];
      batchMap[b.productId].push(b);
    });

    Object.keys(batchMap).forEach(pid => {
      batchMap[pid].sort((a, b) => {
        const ea = a.expiryDate ? new Date(a.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
        const eb = b.expiryDate ? new Date(b.expiryDate).getTime() : Number.MAX_SAFE_INTEGER;
        return ea - eb;
      });
    });

    const netMovements = {};
    movements.forEach(m => {
      const q = Number(m.quantity || 0);
      const dir = Number(m.direction || 0);
      netMovements[m.productId] = (netMovements[m.productId] || 0) + (dir * q);
    });

    const results = products.map(p => {
      const pBatches = batchMap[p.id] || [];
      const totalBatchStock = pBatches.reduce((s, b) => s + Number(b.remainingQty || 0), 0);
      const nextBatch = pBatches[0] || null;

      const baseCategory = p.category?.name || p.specifications?.group || 'General';
      const subcategoryName = p.subcategory?.name || p.specifications?.category || p.specifications?.series || '';
      const unitOfSaleName = p.unit?.abbreviation || p.unit?.name || 'pcs';

      // Live ledger calculation: openingStock + stock movements
      const ledgerMovementStock = Number(p.openingStock || 0) + (netMovements[p.id] || 0);
      const rawCurrentStock = p.currentStock !== null && p.currentStock !== undefined ? Number(p.currentStock) : null;

      // Real live stock: if active batch stock > 0, use batch stock; otherwise rawCurrentStock or ledger movement
      let calculatedLiveStock = 0;
      if (totalBatchStock > 0) {
        calculatedLiveStock = totalBatchStock;
      } else if (rawCurrentStock !== null && !isNaN(rawCurrentStock)) {
        calculatedLiveStock = rawCurrentStock;
      } else {
        calculatedLiveStock = ledgerMovementStock;
      }

      return {
        id: p.id,
        code: p.code,
        systemCode: p.code,
        name: p.name,
        productName: p.productName || p.name,
        category: p.category?.name || baseCategory,
        baseCategory: baseCategory,
        subcategory: subcategoryName,
        unit: unitOfSaleName,
        unitOfSale: unitOfSaleName,
        salePrice: Number(p.salePrice || 0),
        currentStock: calculatedLiveStock,
        stock: calculatedLiveStock,
        directStock: rawCurrentStock !== null ? rawCurrentStock : ledgerMovementStock,
        batchStock: totalBatchStock,
        ledgerStock: ledgerMovementStock,
        activeBatchesCount: pBatches.length,
        nextExpiringBatch: nextBatch ? {
          batchId: nextBatch.id,
          lotId: nextBatch.lotId || null,
          dayNo: nextBatch.dayNo || 1,
          batchNo: nextBatch.batchNo || nextBatch.referenceNo,
          productSerialNo: nextBatch.productSerialNo || null,
          expiryDate: nextBatch.expiryDate,
          remainingQty: Number(nextBatch.remainingQty)
        } : null,
        hsnCode: p.specifications?.hsnCode || p.hsnCode || '21050000',
        gstRate: p.specifications?.gstPercent !== undefined
          ? Number(p.specifications.gstPercent)
          : (Number(p.igst || 0) || (Number(p.cgst || 0) + Number(p.sgst || 0)) || 5),
        cgst: Number(p.cgst || 2.5),
        sgst: Number(p.sgst || 2.5),
        igst: Number(p.igst || 5.0),
        size: p.size || p.specifications?.sizeML || '',
        cavity: p.specifications?.cavity || '',
        series: p.specifications?.series || '',
        description: p.description || '',
        specifications: p.specifications || {},
        alertLevel: Number(p.alertLevel || 0),
        minOrderQty: Math.max(1, Number(p.minOrderQty || 1)),
        workflow_stages: (p.stages || []).map(s => ({
          id: s.stage?.id || s.stageId,
          name: s.stage?.name || 'Stage',
          category: s.stage?.category || 'Thermal & Mixing',
          description: s.stage?.description || '',
          durationMonths: Number(s.months || 0),
          durationDays: Number(s.days || 0),
          durationHours: Number(s.hours || 0),
          durationMinutes: Number(s.minutes || 0)
        }))
      };
    });

    res.json(results);
  } catch (error) {
    next(error);
  }
});

// GET /api/products/bulk-template - Download Product Master import template
router.get('/bulk-template', authenticateToken, async (req, res, next) => {
  try {
    const templateData = [
      {
        'Product Code': 'FP-000101',
        'Product Name': 'Mango Kulfi 100ml',
        'Category': 'Kulfi',
        'UOM': 'pcs',
        'Sale Price (INR)': 45.00,
        'Min Stock Alert': 50,
        'HSN Code': '21050000',
        'GST Rate (%)': 18,
        'Opening Stock': 100,
        'Description': 'Premium creamy mango kulfi'
      },
      {
        'Product Code': 'FP-000102',
        'Product Name': 'Malai Kulfi Stick',
        'Category': 'Kulfi',
        'UOM': 'pcs',
        'Sale Price (INR)': 35.00,
        'Min Stock Alert': 100,
        'HSN Code': '21050000',
        'GST Rate (%)': 18,
        'Opening Stock': 200,
        'Description': 'Rich traditional cardamom malai kulfi'
      }
    ];

    const ws = XLSX.utils.json_to_sheet(templateData);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Products Template');

    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader('Content-Disposition', 'attachment; filename="product_master_template.xlsx"');
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.send(buffer);
  } catch (error) {
    next(error);
  }
});

// POST /api/products/bulk-import - Bulk validate or upsert products from Excel / CSV
router.post('/bulk-import', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Please upload an Excel or CSV file.' });
    }

    const dryRun = req.body.dryRun === 'true' || req.body.dryRun === true;

    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json(sheet);

    if (!rows || rows.length === 0) {
      return res.status(400).json({ error: 'The uploaded sheet is empty.' });
    }

    const validRows = [];
    const errors = [];

    const categories = await prisma.productCategory.findMany({ where: { status: 'ACTIVE' } });
    const uoms = await prisma.uOM.findMany({ where: { isActive: true } });

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const rowNum = i + 2;
      const rowErrors = [];

      const name = (row['Product Name'] || row['name'] || '').toString().trim();
      const code = (row['Product Code'] || row['code'] || '').toString().trim();
      const categoryName = (row['Category'] || row['category'] || '').toString().trim();
      const uomName = (row['UOM'] || row['uom'] || row['Unit'] || 'pcs').toString().trim();
      const salePrice = Number(row['Sale Price (INR)'] || row['Sale Price'] || row['salePrice'] || 0);
      const minStock = Number(row['Min Stock Alert'] || row['minLevel'] || row['Min Stock'] || 0);
      const hsnCode = (row['HSN Code'] || row['hsnCode'] || '21050000').toString().trim();
      const gstRate = Number(row['GST Rate (%)'] || row['gstRate'] || row['GST Rate'] || 18);
      const openingStock = Number(row['Opening Stock'] || row['openingStock'] || 0);
      const description = (row['Description'] || row['description'] || '').toString().trim();

      if (!name) rowErrors.push('Product Name is required');
      if (salePrice < 0 || isNaN(salePrice)) rowErrors.push('Sale Price must be a non-negative number');
      if (gstRate < 0 || gstRate > 28 || isNaN(gstRate)) rowErrors.push('GST Rate must be between 0% and 28%');

      let categoryId = null;
      if (categoryName) {
        const foundCat = categories.find(c => c.name.toLowerCase() === categoryName.toLowerCase());
        if (foundCat) categoryId = foundCat.id;
      }
      if (!categoryId && categories.length > 0) {
        categoryId = categories[0].id;
      }

      let uomId = null;
      if (uomName) {
        const foundUom = uoms.find(u => u.name.toLowerCase() === uomName.toLowerCase() || u.abbreviation.toLowerCase() === uomName.toLowerCase());
        if (foundUom) uomId = foundUom.id;
      }
      if (!uomId && uoms.length > 0) {
        uomId = uoms[0].id;
      }

      if (rowErrors.length > 0) {
        errors.push({
          row: rowNum,
          productName: name || 'Unnamed',
          code: code || 'Auto',
          reasons: rowErrors
        });
      } else {
        validRows.push({
          row: rowNum,
          name,
          code: code || null,
          categoryId,
          unitId: uomId,
          salePrice,
          minStock,
          hsnCode,
          gstRate,
          openingStock,
          description,
          uomName,
          categoryName
        });
      }
    }

    if (dryRun) {
      return res.json({
        dryRun: true,
        totalRows: rows.length,
        validCount: validRows.length,
        errorCount: errors.length,
        validPreview: validRows.slice(0, 10),
        errors
      });
    }

    const importedProducts = await prisma.$transaction(async (tx) => {
      const createdList = [];

      for (const item of validRows) {
        let finalCode = item.code;
        if (!finalCode) {
          finalCode = await generateProductCode(tx);
        }

        const existing = await tx.finishedProduct.findFirst({
          where: {
            OR: [
              { code: finalCode },
              { name: { equals: item.name, mode: 'insensitive' } }
            ],
            deletedAt: null
          }
        });

        let savedProduct;
        if (existing) {
          savedProduct = await tx.finishedProduct.update({
            where: { id: existing.id },
            data: {
              salePrice: item.salePrice,
              hsnCode: item.hsnCode,
              gstRate: item.gstRate,
              alertLevel: item.minStock,
              unitId: item.unitId || existing.unitId,
              categoryId: item.categoryId || existing.categoryId,
            }
          });
        } else {
          savedProduct = await tx.finishedProduct.create({
            data: {
              code: finalCode,
              name: item.name,
              categoryId: item.categoryId,
              unitId: item.unitId,
              salePrice: item.salePrice,
              currentStock: item.openingStock,
              openingStock: item.openingStock,
              alertLevel: item.minStock,
              hsnCode: item.hsnCode,
              gstRate: item.gstRate,
              totalCost: item.salePrice * 0.7,
              createdBy: req.user.id
            }
          });

          await tx.productStockLevel.upsert({
            where: { productId: savedProduct.id },
            update: { minLevel: item.minStock, reorderPoint: item.minStock },
            create: { productId: savedProduct.id, minLevel: item.minStock, reorderPoint: item.minStock, maxLevel: item.minStock * 5 }
          });
        }

        createdList.push(savedProduct);
      }

      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'BULK_IMPORT_PRODUCTS',
          tableName: 'products',
          recordId: 'BULK',
          oldValue: undefined,
          newValue: { importedCount: createdList.length },
          ip: req.ip || '127.0.0.1'
        }
      });

      return createdList;
    });

    await emitActivityNotification({
      type: 'PRODUCT_UPDATED',
      req,
      referenceType: 'PRODUCT',
      referenceId: 'BULK_IMPORT',
      message: `${importedProducts.length} finished product(s) imported in bulk.`,
      metadata: { importedCount: importedProducts.length },
    });

    res.json({
      success: true,
      importedCount: importedProducts.length,
      skippedErrorsCount: errors.length,
      errors
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/products/stock - Current stock per finished product
router.get('/stock', authenticateToken, async (req, res, next) => {
  try {
    const result = await resolveProductStockSummary(prisma);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// GET /api/products/stock/in-out - Full Date-Wise IN / Invoice-OUT / Yellow Waiting-List Ledger
router.get('/stock/in-out', authenticateToken, async (req, res, next) => {
  try {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');

    const result = await resolveProductInOutStock(prisma, req.query || {});
    res.json({
      success: true,
      ...result
    });
  } catch (error) {
    next(error);
  }
});

// GET /api/products/stock/:productId/history - Comprehensive product stock history & stock ledger audit trail
router.get('/stock/:productId/history', authenticateToken, async (req, res, next) => {
  try {
    const history = await resolveProductStockHistory(prisma, req.params.productId);
    if (!history) {
      return res.status(404).json({ error: 'Finished Product not found' });
    }
    res.json(history);
  } catch (error) {
    next(error);
  }
});

// GET /api/products/low-stock - Products below min stock
router.get('/low-stock', authenticateToken, async (req, res, next) => {
  try {
    const result = await resolveLowStockProducts(prisma);
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// POST /api/products/stock/levels - Set min/max/reorder levels
router.post('/stock/levels', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const schema = z.object({
      productId: z.string().uuid(),
      minLevel: z.coerce.number().nonnegative(),
      maxLevel: z.coerce.number().nonnegative(),
      reorderPoint: z.coerce.number().nonnegative()
    });

    const data = schema.parse(req.body);

    const level = await prisma.productStockLevel.upsert({
      where: { productId: data.productId },
      update: {
        minLevel: data.minLevel,
        maxLevel: data.maxLevel,
        reorderPoint: data.reorderPoint,
        updatedBy: req.user.id
      },
      create: {
        productId: data.productId,
        minLevel: data.minLevel,
        maxLevel: data.maxLevel,
        reorderPoint: data.reorderPoint,
        updatedBy: req.user.id
      }
    });

    res.json(level);
  } catch (error) {
    next(error);
  }
});

// GET /api/products/stock/movements - Fetch all stock movements
router.get('/stock/movements', authenticateToken, async (req, res, next) => {
  try {
    const movements = await resolveProductStockMovements(prisma);
    res.json(movements);
  } catch (error) {
    next(error);
  }
});

// Helper to generate unique reference code for product wastage (PW-XXXXXX)
const generateWastageReference = async (tx) => {
  const result = await tx.$queryRaw`
    SELECT reference_no FROM product_wastages 
    ORDER BY reference_no DESC 
    LIMIT 1 
    FOR UPDATE
  `;
  const lastRecord = Array.isArray(result) && result.length > 0 ? result[0] : null;

  if (!lastRecord || !lastRecord.reference_no) {
    return 'PW-000001';
  }

  const lastNumberStr = lastRecord.reference_no.split('-')[1];
  const lastNumber = parseInt(lastNumberStr, 10);
  const nextNumber = lastNumber + 1;
  return `PW-${String(nextNumber).padStart(6, '0')}`;
};

// GET /api/products/wastage - Get all product wastage records
router.get('/wastage', authenticateToken, async (req, res, next) => {
  try {
    const wastages = await prisma.productWastage.findMany({
      include: {
        product: true,
        creator: {
          select: { id: true, name: true, role: true }
        }
      },
      orderBy: { date: 'desc' }
    });
    res.json(wastages);
  } catch (error) {
    next(error);
  }
});

// POST /api/products/wastage - Create a new product wastage record
router.post('/wastage', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const schema = z.object({
      productId: z.string().uuid(),
      quantity: z.coerce.number().positive(),
      note: z.string().optional(),
      date: z.string().optional()
    });

    const data = schema.parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      // 1. Calculate current stock for the product
      const product = await tx.finishedProduct.findUnique({
        where: { id: data.productId }
      });
      if (!product) {
        throw new Error('Product not found');
      }

      const sumIn = await tx.productStockMovement.aggregate({
        where: { productId: data.productId, direction: 1 },
        _sum: { quantity: true }
      });
      const sumOut = await tx.productStockMovement.aggregate({
        where: { productId: data.productId, direction: -1 },
        _sum: { quantity: true }
      });
      const currentStock = Number(product.openingStock || 0) + Number(sumIn._sum.quantity || 0) - Number(sumOut._sum.quantity || 0);

      // Validate wastage quantity is under or equal to current stock
      if (data.quantity > currentStock) {
        throw new Error(`Wastage quantity (${data.quantity}) cannot exceed current stock (${currentStock})`);
      }

      const referenceNo = await generateWastageReference(tx);

      // 2. Create the wastage record
      const wastage = await tx.productWastage.create({
        data: {
          referenceNo,
          productId: data.productId,
          quantity: data.quantity,
          note: data.note || null,
          date: data.date ? new Date(data.date) : new Date(),
          createdBy: req.user.id
        },
        include: { product: true }
      });

      // 3. Log a stock movement OUT (-1) for this wastage
      await tx.productStockMovement.create({
        data: {
          productId: data.productId,
          type: 'adjustment',
          quantity: data.quantity,
          direction: -1,
          note: `Wastage ${referenceNo}: ${data.note || 'No notes'}`,
          createdBy: req.user.id
        }
      });

      return wastage;
    });

    res.status(201).json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(400).json({ error: error.message });
  }
});

// PUT /api/products/wastage/:id - Update product wastage
router.put('/wastage/:id', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const id = req.params.id;
    const schema = z.object({
      productId: z.string().uuid(),
      quantity: z.coerce.number().positive(),
      note: z.string().optional(),
      date: z.string().optional()
    });

    const data = schema.parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.productWastage.findUnique({
        where: { id }
      });
      if (!existing) {
        throw new Error('Product wastage record not found');
      }

      // Calculate current stock excluding the current wastage record's movement
      const product = await tx.finishedProduct.findUnique({
        where: { id: data.productId }
      });
      if (!product) {
        throw new Error('Product not found');
      }

      // Get all movements IN
      const sumIn = await tx.productStockMovement.aggregate({
        where: { productId: data.productId, direction: 1 },
        _sum: { quantity: true }
      });
      // Get all movements OUT
      const sumOut = await tx.productStockMovement.aggregate({
        where: { productId: data.productId, direction: -1 },
        _sum: { quantity: true }
      });

      // Find the stock movement for this wastage
      const movement = await tx.productStockMovement.findFirst({
        where: {
          productId: existing.productId,
          direction: -1,
          note: { startsWith: `Wastage ${existing.referenceNo}` }
        }
      });

      const movementQty = movement ? Number(movement.quantity) : Number(existing.quantity);
      
      // Stock without this wastage record
      const stockBeforeThisWastage = Number(product.openingStock || 0) + Number(sumIn._sum.quantity || 0) - Number(sumOut._sum.quantity || 0) + movementQty;

      if (data.quantity > stockBeforeThisWastage) {
        throw new Error(`Wastage quantity (${data.quantity}) cannot exceed available stock (${stockBeforeThisWastage})`);
      }

      // Update the wastage record
      const updatedWastage = await tx.productWastage.update({
        where: { id },
        data: {
          productId: data.productId,
          quantity: data.quantity,
          note: data.note || null,
          date: data.date ? new Date(data.date) : new Date(),
        },
        include: { product: true }
      });

      // Update or recreate the stock movement
      if (movement) {
        await tx.productStockMovement.update({
          where: { id: movement.id },
          data: {
            productId: data.productId,
            quantity: data.quantity,
            note: `Wastage ${existing.referenceNo}: ${data.note || 'No notes'}`,
            createdBy: req.user.id
          }
        });
      } else {
        await tx.productStockMovement.create({
          data: {
            productId: data.productId,
            type: 'adjustment',
            quantity: data.quantity,
            direction: -1,
            note: `Wastage ${existing.referenceNo}: ${data.note || 'No notes'}`,
            createdBy: req.user.id
          }
        });
      }

      return updatedWastage;
    });

    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.errors });
    }
    res.status(400).json({ error: error.message });
  }
});

// DELETE /api/products/wastage/:id - Delete product wastage
router.delete('/wastage/:id', authenticateToken, roleMiddleware(['MAIN_MASTER']), async (req, res, next) => {
  try {
    const id = req.params.id;

    await prisma.$transaction(async (tx) => {
      const existing = await tx.productWastage.findUnique({
        where: { id }
      });
      if (!existing) {
        throw new Error('Product wastage record not found');
      }

      // Delete the stock movement first
      await tx.productStockMovement.deleteMany({
        where: {
          productId: existing.productId,
          direction: -1,
          note: { startsWith: `Wastage ${existing.referenceNo}` }
        }
      });

      // Delete the wastage record
      await tx.productWastage.delete({
        where: { id }
      });
    });

    res.json({ message: 'Product wastage record deleted and stock restored successfully' });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
});

// GET /api/products - list all products
router.get('/', authenticateToken, async (req, res, next) => {
  try {
    const includeDeleted = req.query.includeDeleted === 'true';
    const products = await prisma.finishedProduct.findMany({
      where: includeDeleted ? undefined : { deletedAt: null },
      include: {
        category: true,
        base: true,
        subcategory: {
          include: {
            specTemplate: {
              include: {
                fields: { orderBy: [{ section: 'asc' }, { displayOrder: 'asc' }] }
              }
            }
          }
        },
        unit: true,
        bom: { include: { rawMaterial: true } },
        nonInventoryCosts: { include: { item: true } },
        stages: { include: { stage: true } },
        stockLevels: true
      },
      orderBy: { createdAt: 'desc' }
    });

    // Fetch movements for all products to compute live stock
    const movements = await prisma.productStockMovement.findMany({
      select: {
        productId: true,
        quantity: true,
        direction: true
      }
    });

    const netMovements = {};
    movements.forEach(m => {
      const q = Number(m.quantity || 0);
      const dir = Number(m.direction || 0);
      netMovements[m.productId] = (netMovements[m.productId] || 0) + (dir * q);
    });

    const liveProducts = products.map(p => {
      const net = netMovements[p.id] || 0;
      const liveStock = Number(p.openingStock || 0) + net;
      return {
        ...p,
        currentStock: liveStock
      };
    });

    res.json(liveProducts);
  } catch (error) {
    next(error);
  }
});

// GET /api/products/next-code - Fetch latest auto-generated FP-XXXXXX code strictly based on FP- series
router.get('/next-code', authenticateToken, async (req, res, next) => {
  try {
    const nextCode = await getNextProductCode(prisma);
    res.json({ code: nextCode });
  } catch (err) {
    next(err);
  }
});

// GET /api/products/:id - product detail
router.get('/:id', authenticateToken, async (req, res, next) => {
  try {
    let product = null;
    try {
      product = await prisma.finishedProduct.findFirst({
        where: { id: req.params.id, deletedAt: null },
        include: {
          category: true,
          subcategory: {
            include: {
              specTemplate: {
                include: {
                  fields: { orderBy: [{ section: 'asc' }, { displayOrder: 'asc' }] }
                }
              }
            }
          },
          unit: true,
          bom: { include: { rawMaterial: true } },
          nonInventoryCosts: { include: { item: true } },
          stages: { include: { stage: true } },
          stockLevels: true
        }
      });
    } catch (errWithSub) {
      product = await prisma.finishedProduct.findFirst({
        where: { id: req.params.id, deletedAt: null },
        include: {
          category: true,
          unit: true,
          bom: { include: { rawMaterial: true } },
          nonInventoryCosts: { include: { item: true } },
          stages: { include: { stage: true } },
          stockLevels: true
        }
      });
    }

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    // Fetch movements for this product to compute live stock
    const movements = await prisma.productStockMovement.findMany({
      where: { productId: product.id },
      select: {
        quantity: true,
        direction: true
      }
    });

    let net = 0;
    movements.forEach(m => {
      net += Number(m.direction || 0) * Number(m.quantity || 0);
    });

    product.currentStock = Number(product.openingStock || 0) + net;

    res.json(product);
  } catch (error) {
    next(error);
  }
});

// GET /api/products/:id/available-batches - Batches for FEFO & manual picking
router.get('/:id/available-batches', authenticateToken, async (req, res, next) => {
  try {
    const batchAllocationService = require('../../services/batchAllocation.service');
    const batches = await batchAllocationService.getAvailableBatches(req.params.id);
    res.json(batches);
  } catch (error) {
    next(error);
  }
});

// GET /api/products/:id/bom - Get product BOM
router.get('/:id/bom', authenticateToken, async (req, res, next) => {
  try {
    const bom = await prisma.productBOM.findMany({
      where: { productId: req.params.id },
      include: { rawMaterial: true }
    });
    res.json(bom);
  } catch (error) {
    next(error);
  }
});

// POST /api/products/:id/bom/expand?qty=X - Expand BoM by qty with stock check
router.post('/:id/bom/expand', authenticateToken, async (req, res, next) => {
  try {
    const qty = Number(req.query.qty || req.body.qty || 1);
    const bom = await prisma.productBOM.findMany({
      where: { productId: req.params.id },
      include: { rawMaterial: true }
    });

    const expanded = bom.map(item => {
      const requiredQty = Number(item.consumptionPerUnit) * qty;
      const availableStock = Number(item.rawMaterial.currentStock || 0);
      const isSufficient = availableStock >= requiredQty;

      return {
        id: item.id,
        rawMaterialId: item.rmId,
        rawMaterialName: item.rawMaterial.name,
        rawMaterialCode: item.rawMaterial.code,
        consumption: Number(item.consumptionPerUnit),
        requiredQty,
        availableStock,
        unitCost: Number(item.unitPrice),
        totalCost: requiredQty * Number(item.unitPrice),
        status: isSufficient ? 'Sufficient' : 'Insufficient'
      };
    });

    const totalRmCost = expanded.reduce((sum, item) => sum + item.totalCost, 0);

    res.json({
      items: expanded,
      totalRmCost
    });
  } catch (error) {
    next(error);
  }
});

// Shared robust schema for Product Creation & Update
const formatZodError = (err) => {
  if (err instanceof z.ZodError) {
    return err.errors.map(e => `${e.path.length > 0 ? e.path.join('.') : 'field'}: ${e.message}`).join(', ');
  }
  return err?.message || 'Validation failed';
};

const productValidationSchema = z.object({
  code: z.string().trim().optional().nullable(),
  name: z.string().trim().min(1, 'Product name is required'),
  categoryId: z.string().trim().min(1, 'Category is required'),
  subcategoryId: z.string().optional().nullable(),
  sku: z.string().optional().nullable(),
  barcode: z.string().optional().nullable(),
  specifications: z.record(z.any()).optional().nullable().default({}),
  customAttributes: z.array(z.object({
    key: z.string(),
    value: z.any()
  })).optional().nullable().default([]),

  // Universal Core Attributes
  brand: z.string().optional().nullable(),
  productName: z.string().optional().nullable(),
  categoryPathText: z.string().optional().nullable(),
  description: z.string().optional().nullable(),
  dimensionLength: z.preprocess(v => v !== '' && v !== null && v !== undefined ? Number(v) : null, z.number().nullable().optional()),
  dimensionWidth: z.preprocess(v => v !== '' && v !== null && v !== undefined ? Number(v) : null, z.number().nullable().optional()),
  dimensionHeight: z.preprocess(v => v !== '' && v !== null && v !== undefined ? Number(v) : null, z.number().nullable().optional()),
  dimensionUnit: z.string().optional().nullable().default('cm'),
  weightValue: z.preprocess(v => v !== '' && v !== null && v !== undefined ? Number(v) : null, z.number().nullable().optional()),
  weightUnit: z.string().optional().nullable().default('kg'),
  material: z.string().optional().nullable(),
  color: z.string().optional().nullable(),
  size: z.string().optional().nullable(),
  modelNumber: z.string().optional().nullable(),
  upcEan: z.string().optional().nullable(),
  countryOfOrigin: z.string().optional().nullable(),
  warranty: z.string().optional().nullable(),
  keyFeatures: z.string().optional().nullable(),

  unitId: z.string().trim().min(1, 'Unit of sale is required'),
  stockMethod: z.string().default('FIFO'),
  openingStock: z.preprocess(v => Math.max(0, Number(v) || 0), z.number().nonnegative().default(0)),
  alertLevel: z.preprocess(v => Math.max(0, Number(v) || 0), z.number().nonnegative().default(0)),
  minOrderQty: z.preprocess(v => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 1 ? Math.round(n) : 1;
  }, z.number().int().min(1).default(1)),
  profitMargin: z.preprocess(v => Math.max(0, Number(v) || 0), z.number().nonnegative().default(0)),
  salePrice: z.preprocess(v => Math.max(0, Number(v) || 0), z.number().nonnegative().optional().nullable().default(0)),
  cgst: z.preprocess(v => Number(v) || 0, z.number().default(18)),
  sgst: z.preprocess(v => Number(v) || 0, z.number().default(9)),
  igst: z.preprocess(v => Number(v) || 0, z.number().default(9)),
  bom: z.array(z.object({
    rmId: z.string().min(1, 'Raw material is required'),
    consumption: z.preprocess(v => Math.max(0, Number(v) || 0), z.number().nonnegative().default(0)),
    unitPrice: z.preprocess(v => Math.max(0, Number(v) || 0), z.number().nonnegative().default(0)),
    totalCost: z.preprocess(v => Math.max(0, Number(v) || 0), z.number().nonnegative().default(0))
  })).default([]),
  nonInventoryCosts: z.array(z.object({
    itemId: z.string().min(1, 'Cost factor item is required'),
    cost: z.preprocess(v => Math.max(0, Number(v) || 0), z.number().nonnegative().default(0))
  })).default([]),
  stages: z.array(z.object({
    stageId: z.string().min(1, 'Stage is required'),
    months: z.preprocess(v => Math.max(0, Math.round(Number(v) || 0)), z.number().int().nonnegative().default(0)),
    days: z.preprocess(v => Math.max(0, Math.round(Number(v) || 0)), z.number().int().nonnegative().default(0)),
    hours: z.preprocess(v => Math.max(0, Math.round(Number(v) || 0)), z.number().int().nonnegative().default(0)),
    minutes: z.preprocess(v => Math.max(0, Math.round(Number(v) || 0)), z.number().int().nonnegative().default(0)),
    sortOrder: z.preprocess(v => Math.max(0, Math.round(Number(v) || 0)), z.number().int().nonnegative().default(0))
  })).default([]),
  expectedOutput: z.preprocess(v => Math.max(1, Number(v) || 1), z.number().nonnegative().optional().nullable().default(1)),
  sopSteps: z.array(z.object({
    stepNumber: z.preprocess(v => Math.max(1, Math.round(Number(v) || 1)), z.number().int().default(1)),
    instruction: z.preprocess(v => (v === null || v === undefined ? '' : String(v)), z.string().default('')),
    tempTime: z.preprocess(v => (v === null || v === undefined ? '' : String(v)), z.string().optional().nullable().default('')),
    safetyNote: z.preprocess(v => (v === null || v === undefined ? '' : String(v)), z.string().optional().nullable().default(''))
  })).optional().nullable().default([]),
  imageUrl: z.string().optional().nullable(),
  isSopLocked: z.boolean().optional()
});

// POST /api/products/generate-sku - Smart Auto-Generated SKU and Barcode
router.post('/generate-sku', authenticateToken, async (req, res, next) => {
  try {
    const { categoryId, subcategoryId, name } = req.body;
    let catPrefix = 'CAT';
    let subPrefix = 'GEN';

    if (categoryId) {
      const cat = await prisma.productCategory.findUnique({ where: { id: categoryId } });
      if (cat) catPrefix = cat.code || cat.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
    }

    if (subcategoryId) {
      const sub = await prisma.productSubcategory.findUnique({ where: { id: subcategoryId } });
      if (sub) subPrefix = sub.skuPrefix || sub.code || sub.name.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
    }

    const words = (name || 'PRD').trim().split(/\s+/).filter(Boolean);
    let initials = '';
    if (words.length === 1) {
      initials = words[0].slice(0, 4).toUpperCase();
    } else {
      initials = words.map(w => w[0]).join('').slice(0, 4).toUpperCase();
    }
    if (!initials) initials = 'ITEM';

    const basePrefix = `${catPrefix}-${subPrefix}-${initials}`;

    // Query highest existing sequence
    const existing = await prisma.finishedProduct.findMany({
      where: { sku: { startsWith: basePrefix } },
      select: { sku: true },
      orderBy: { sku: 'desc' },
      take: 1
    });

    let nextSeq = 1;
    if (existing.length > 0 && existing[0].sku) {
      const segs = existing[0].sku.split('-');
      const lastNum = parseInt(segs[segs.length - 1], 10);
      if (!isNaN(lastNum)) nextSeq = lastNum + 1;
    }

    const sku = `${basePrefix}-${String(nextSeq).padStart(4, '0')}`;
    const barcode = `890${String(Date.now()).slice(-9)}${Math.floor(Math.random() * 10)}`;

    res.json({
      sku,
      barcode,
      basePrefix,
      sequence: nextSeq
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/products/bulk-import - Material Master Excel Bulk Upload with Dynamic Specification Validation
router.post('/bulk-import', authenticateToken, roleMiddleware(['MAIN_MASTER']), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file || !req.file.buffer) {
      return res.status(400).json({ error: 'Please upload an Excel (.xlsx, .xls) or CSV file' });
    }

    const workbook = XLSX.read(req.file.buffer, { type: 'buffer' });
    const firstSheetName = workbook.SheetNames[0];
    const sheet = workbook.Sheets[firstSheetName];
    const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });

    if (rawRows.length === 0) {
      return res.status(400).json({ error: 'The uploaded sheet contains no data rows.' });
    }

    // Pre-fetch all categories, subcategories with templates, and UOMs
    const [categories, subcategories, uoms] = await Promise.all([
      prisma.productCategory.findMany(),
      prisma.productSubcategory.findMany({
        include: { specTemplate: { include: { fields: true } } }
      }),
      prisma.uOM.findMany()
    ]);

    const results = {
      totalRows: rawRows.length,
      successCount: 0,
      failedCount: 0,
      errors: [],
      created: []
    };

    for (let i = 0; i < rawRows.length; i++) {
      const row = rawRows[i];
      const rowNum = i + 2;
      const rowErrors = [];

      const rawName = String(row.Product_Name || row.name || row['Product Name'] || '').trim();
      if (!rawName) {
        rowErrors.push('Product_Name is required');
      }

      // Resolve Category
      const rawCat = String(row.Category || row.category || '').trim();
      let matchedCat = null;
      if (rawCat) {
        matchedCat = categories.find(c =>
          c.id === rawCat ||
          c.name.toLowerCase() === rawCat.toLowerCase() ||
          (c.code && c.code.toLowerCase() === rawCat.toLowerCase())
        );
      }
      if (!matchedCat && categories.length > 0) {
        matchedCat = categories[0];
      }

      if (!matchedCat) {
        rowErrors.push(`Category '${rawCat}' could not be resolved`);
      }

      // Resolve Subcategory
      const rawSub = String(row.Subcategory || row.subcategory || '').trim();
      let matchedSub = null;
      if (rawSub) {
        matchedSub = subcategories.find(s =>
          (matchedCat ? s.categoryId === matchedCat.id : true) &&
          (s.id === rawSub || s.name.toLowerCase() === rawSub.toLowerCase() || s.code.toLowerCase() === rawSub.toLowerCase())
        );
      }

      // Resolve UOM
      const rawUom = String(row.UOM || row.uom || row.Unit || 'pcs').trim().toLowerCase();
      let matchedUom = uoms.find(u => u.name.toLowerCase() === rawUom || u.abbreviation.toLowerCase() === rawUom);
      if (!matchedUom) {
        matchedUom = uoms[0];
      }

      // Dynamic Specifications parsing and validation
      const specifications = {};
      if (matchedSub && matchedSub.specTemplate && matchedSub.specTemplate.fields) {
        const fields = matchedSub.specTemplate.fields;
        for (const f of fields) {
          const matchingRowKey = Object.keys(row).find(k => {
            const clean = k.toLowerCase().replace(/^spec:\s*/, '');
            return clean.startsWith(f.fieldName.toLowerCase()) || clean.startsWith(f.fieldKey.toLowerCase());
          });

          const val = matchingRowKey !== undefined ? row[matchingRowKey] : undefined;

          if (f.isMandatory && (val === undefined || val === null || String(val).trim() === '')) {
            rowErrors.push(`Mandatory specification '${f.fieldName}' is missing`);
          } else if (val !== undefined && val !== null && String(val).trim() !== '') {
            if (f.fieldType === 'NUMBER') {
              const numVal = Number(val);
              if (isNaN(numVal)) {
                rowErrors.push(`Specification '${f.fieldName}' must be a valid number`);
              } else {
                if (f.minValue !== null && numVal < Number(f.minValue)) {
                  rowErrors.push(`Specification '${f.fieldName}' value ${numVal} is below minimum allowed ${f.minValue}`);
                }
                if (f.maxValue !== null && numVal > Number(f.maxValue)) {
                  rowErrors.push(`Specification '${f.fieldName}' value ${numVal} exceeds maximum allowed ${f.maxValue}`);
                }
                specifications[f.fieldKey] = numVal;
              }
            } else if (f.fieldType === 'BOOLEAN') {
              const strVal = String(val).toLowerCase().trim();
              specifications[f.fieldKey] = strVal === 'true' || strVal === 'yes' || strVal === '1';
            } else {
              specifications[f.fieldKey] = String(val).trim();
            }
          }
        }
      }

      if (rowErrors.length > 0) {
        results.failedCount++;
        results.errors.push({ row: rowNum, product: rawName || 'Unknown', errors: rowErrors });
        continue;
      }

      try {
        await prisma.$transaction(async (tx) => {
          const code = await generateProductCode(tx);
          const salePrice = Number(row.Sale_Price || row.salePrice || 0);
          const openingStock = Number(row.Opening_Stock || row.openingStock || 0);
          const alertLevel = Number(row.Alert_Level || row.alertLevel || 0);

          const newProduct = await tx.finishedProduct.create({
            data: {
              code,
              name: rawName.toUpperCase(),
              categoryId: matchedCat.id,
              subcategoryId: matchedSub?.id || null,
              unitId: matchedUom.id,
              stockMethod: 'FIFO',
              salePrice,
              openingStock,
              currentStock: openingStock,
              alertLevel,
              totalCost: 0,
              profitMargin: 0,
              cgst: 9,
              sgst: 9,
              igst: 0,
              createdBy: req.user.id,
              sku: row.SKU ? String(row.SKU).trim().toUpperCase() : null,
              brand: row.Brand ? String(row.Brand).trim().toUpperCase() : null,
              productName: rawName.toUpperCase(),
              categoryPathText: `${matchedCat.name} > ${matchedSub?.name || 'GENERAL'}`.toUpperCase(),
              description: row.Description ? String(row.Description).trim() : null,
              dimensionLength: row.Dimension_Length ? Number(row.Dimension_Length) : null,
              dimensionWidth: row.Dimension_Width ? Number(row.Dimension_Width) : null,
              dimensionHeight: row.Dimension_Height ? Number(row.Dimension_Height) : null,
              dimensionUnit: row.Dimension_Unit ? String(row.Dimension_Unit).trim().toLowerCase() : 'cm',
              weightValue: row.Weight ? Number(row.Weight) : null,
              weightUnit: row.Weight_Unit ? String(row.Weight_Unit).trim().toLowerCase() : 'kg',
              material: row.Material ? String(row.Material).trim().toUpperCase() : null,
              color: row.Color ? String(row.Color).trim().toUpperCase() : null,
              size: row.Size ? String(row.Size).trim().toUpperCase() : null,
              modelNumber: row.Model_Number ? String(row.Model_Number).trim().toUpperCase() : null,
              upcEan: row.UPC_EAN ? String(row.UPC_EAN).trim() : null,
              countryOfOrigin: row.Country_of_Origin ? String(row.Country_of_Origin).trim().toUpperCase() : 'INDIA',
              warranty: row.Warranty ? String(row.Warranty).trim() : null,
              keyFeatures: row.Key_Features ? String(row.Key_Features).trim() : null,
              specifications
            }
          });

          results.created.push({ id: newProduct.id, code: newProduct.code, name: newProduct.name });
          results.successCount++;
        });
      } catch (insertErr) {
        results.failedCount++;
        results.errors.push({ row: rowNum, product: rawName, errors: [insertErr.message] });
      }
    }

    res.json(results);
  } catch (err) {
    next(err);
  }
});

// POST /api/products - Create Product
router.post('/', authenticateToken, roleMiddleware(['MAIN_MASTER']), async (req, res, next) => {
  try {
    const data = productValidationSchema.parse(req.body);

    const product = await prisma.$transaction(async (tx) => {
      let code;
      if (data.code && String(data.code).trim().length > 0) {
        const customCode = String(data.code).trim().toUpperCase();
        const existing = await tx.finishedProduct.findFirst({
          where: { code: customCode, deletedAt: null }
        });
        if (existing) {
          throw new Error(`Product system code "${customCode}" is already in use by another product.`);
        }
        code = customCode;
      } else {
        code = await generateProductCode(tx);
      }

      // Resolve static UOM label/UUID
      const resolvedUomId = await resolveUomId(tx, data.unitId);
      if (!resolvedUomId) {
        throw new Error('Invalid UOM provided');
      }

      // Calculate cost aggregates
      const totalRawMaterialCost = data.bom.reduce((sum, b) => sum + Number(b.totalCost), 0);
      const totalNonInventoryCost = data.nonInventoryCosts.reduce((sum, n) => sum + Number(n.cost), 0);
      const totalCost = totalRawMaterialCost + totalNonInventoryCost;
      const salePrice = data.salePrice !== undefined ? Number(data.salePrice) : totalCost * (1 + Number(data.profitMargin) / 100);

      // 1. Create main product
      const newProduct = await tx.finishedProduct.create({
        data: {
          code,
          name: data.name ? data.name.trim().toUpperCase() : data.name,
          categoryId: data.categoryId,
          unitId: resolvedUomId,
          stockMethod: data.stockMethod,
          totalRawMaterialCost,
          totalNonInventoryCost,
          totalCost,
          profitMargin: data.profitMargin,
          cgst: data.cgst,
          sgst: data.sgst,
          igst: data.igst,
          salePrice,
          openingStock: data.openingStock,
          currentStock: data.openingStock,
          alertLevel: data.alertLevel,
          minOrderQty: data.minOrderQty ?? 1,
          expectedOutput: data.expectedOutput || null,
          sopSteps: data.sopSteps || null,
          isSopLocked: data.isSopLocked !== undefined ? data.isSopLocked : (data.sopSteps && data.sopSteps.length > 0 ? true : false),
          sopHistory: [],
          imageUrl: data.imageUrl || null,
          createdBy: req.user.id,
          // Classification & Dynamic Specs
          subcategoryId: data.subcategoryId || null,
          sku: data.sku ? String(data.sku).trim().toUpperCase() : null,
          barcode: data.barcode ? String(data.barcode).trim().toUpperCase() : null,
          specifications: data.specifications || {},
          customAttributes: data.customAttributes || [],
          // Universal Core Attributes
          brand: data.brand ? String(data.brand).trim().toUpperCase() : null,
          productName: (data.productName || data.name).trim().toUpperCase(),
          categoryPathText: data.categoryPathText ? String(data.categoryPathText).trim().toUpperCase() : null,
          description: data.description ? String(data.description).trim() : null,
          dimensionLength: data.dimensionLength !== undefined && data.dimensionLength !== null ? Number(data.dimensionLength) : null,
          dimensionWidth: data.dimensionWidth !== undefined && data.dimensionWidth !== null ? Number(data.dimensionWidth) : null,
          dimensionHeight: data.dimensionHeight !== undefined && data.dimensionHeight !== null ? Number(data.dimensionHeight) : null,
          dimensionUnit: data.dimensionUnit || 'cm',
          weightValue: data.weightValue !== undefined && data.weightValue !== null ? Number(data.weightValue) : null,
          weightUnit: data.weightUnit || 'kg',
          material: data.material ? String(data.material).trim().toUpperCase() : null,
          color: data.color ? String(data.color).trim().toUpperCase() : null,
          size: data.size ? String(data.size).trim().toUpperCase() : null,
          modelNumber: data.modelNumber ? String(data.modelNumber).trim().toUpperCase() : null,
          upcEan: data.upcEan ? String(data.upcEan).trim() : null,
          countryOfOrigin: data.countryOfOrigin ? String(data.countryOfOrigin).trim().toUpperCase() : null,
          warranty: data.warranty ? String(data.warranty).trim() : null,
          keyFeatures: data.keyFeatures ? String(data.keyFeatures).trim() : null
        }
      });

      // 2. Create BOM items
      if (data.bom.length > 0) {
        await tx.productBOM.createMany({
          data: data.bom.map(b => ({
            productId: newProduct.id,
            rmId: b.rmId,
            consumptionPerUnit: b.consumption,
            unitPrice: b.unitPrice,
            totalCost: b.totalCost
          }))
        });
      }

      // 3. Create Non-Inventory cost items
      if (data.nonInventoryCosts.length > 0) {
        await tx.productNonInventoryCost.createMany({
          data: data.nonInventoryCosts.map(n => ({
            productId: newProduct.id,
            itemId: n.itemId,
            cost: n.cost
          }))
        });
      }

      // 4. Create stages
      if (data.stages.length > 0) {
        const stageRecords = [];
        for (let idx = 0; idx < data.stages.length; idx++) {
          const s = data.stages[idx];
          const resolvedId = await resolveStageId(tx, s.stageId);
          if (resolvedId) {
            stageRecords.push({
              productId: newProduct.id,
              stageId: resolvedId,
              months: s.months,
              days: s.days,
              hours: s.hours,
              minutes: s.minutes,
              sortOrder: s.sortOrder !== undefined ? s.sortOrder : idx
            });
          }
        }
        if (stageRecords.length > 0) {
          await tx.productStage.createMany({ data: stageRecords });
        }
      }

      // Write action to Audit Log
      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'CREATE_PRODUCT',
          tableName: 'products',
          recordId: newProduct.id,
          newValue: {
            code: newProduct.code,
            name: newProduct.name,
            totalCost: newProduct.totalCost,
            salePrice: newProduct.salePrice
          },
          ip: req.ip || '127.0.0.1'
        }
      });

      return newProduct;
    });

    await emitActivityNotification({
      type: 'PRODUCT_UPDATED',
      req,
      referenceType: 'PRODUCT',
      referenceId: product.id,
      message: `Finished Product "${product.name}" (${product.code}) created.`,
      metadata: { productId: product.id, code: product.code, name: product.name },
    });

    res.status(201).json(product);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const formatted = formatZodError(error);
      console.warn('[ZOD VALIDATION IN POST PRODUCT]:', formatted);
      return res.status(400).json({ error: formatted, details: error.errors });
    }
    const msg = String(error?.message || '');
    const isClientValidation =
      (Number(error?.statusCode) >= 400 && Number(error?.statusCode) < 500) ||
      /already in use|already exists|duplicate|required|invalid|must be|not found/i.test(msg);
    if (isClientValidation) {
      console.warn('[PRODUCT CREATE VALIDATION]:', msg);
      return res.status(Number(error?.statusCode) || 400).json({ error: msg || 'Failed to create product' });
    }
    console.error('\n[PRODUCT CREATE ERROR]:', error);
    return res.status(400).json({ error: error.message || 'Failed to create product' });
  }
});

// PUT /api/products/:id - Update Product
router.put('/:id', authenticateToken, roleMiddleware(['MAIN_MASTER']), async (req, res, next) => {
  try {
    const id = req.params.id;
    const data = productValidationSchema.parse(req.body);

    const product = await prisma.$transaction(async (tx) => {
      const existing = await tx.finishedProduct.findFirst({
        where: { id, deletedAt: null },
        include: { bom: true }
      });

      if (!existing) {
        throw new Error('Product not found or deleted');
      }

      // Resolve static UOM label/UUID
      const resolvedUomId = await resolveUomId(tx, data.unitId);
      if (!resolvedUomId) {
        throw new Error('Invalid UOM provided');
      }

      // Calculate cost aggregates
      const totalRawMaterialCost = data.bom.reduce((sum, b) => sum + Number(b.totalCost), 0);
      const totalNonInventoryCost = data.nonInventoryCosts.reduce((sum, n) => sum + Number(n.cost), 0);
      const totalCost = totalRawMaterialCost + totalNonInventoryCost;
      const salePrice = data.salePrice !== undefined ? Number(data.salePrice) : totalCost * (1 + Number(data.profitMargin) / 100);

      // Archive previous SOP values if locked and edited
      let updatedSopHistory = Array.isArray(existing.sopHistory) ? [...existing.sopHistory] : [];
      if (existing.isSopLocked && (
        JSON.stringify(existing.sopSteps) !== JSON.stringify(data.sopSteps) ||
        JSON.stringify(existing.bom.map(b => ({ rmId: b.rmId, consumption: Number(b.consumptionPerUnit) }))) !== 
        JSON.stringify(data.bom.map(b => ({ rmId: b.rmId, consumption: b.consumption }))) ||
        Number(existing.expectedOutput) !== Number(data.expectedOutput)
      )) {
        const editorUser = await tx.user.findUnique({ where: { id: req.user.id } });
        const editorName = editorUser ? editorUser.name : req.user.role;
        
        updatedSopHistory.push({
          date: new Date().toISOString(),
          editorName,
          expectedOutput: existing.expectedOutput ? Number(existing.expectedOutput) : null,
          sopSteps: existing.sopSteps,
          bom: existing.bom.map(b => ({
            rmId: b.rmId,
            consumption: Number(b.consumptionPerUnit),
            unitPrice: Number(b.unitPrice),
            totalCost: Number(b.totalCost)
          }))
        });
      }

      let updateCode = existing.code;
      if (data.code && String(data.code).trim().length > 0 && String(data.code).trim().toUpperCase() !== existing.code) {
        const customCode = String(data.code).trim().toUpperCase();
        const duplicate = await tx.finishedProduct.findFirst({
          where: { code: customCode, id: { not: existing.id }, deletedAt: null }
        });
        if (duplicate) {
          throw new Error(`Product system code "${customCode}" is already in use by another product.`);
        }
        updateCode = customCode;
      }

      // Maintain Price Revision History if salePrice was changed
      let specsToSave = data.specifications !== undefined
        ? (typeof data.specifications === 'string' ? JSON.parse(data.specifications || '{}') : (data.specifications || {}))
        : (existing.specifications || {});
      if (typeof specsToSave !== 'object' || specsToSave === null || Array.isArray(specsToSave)) {
        specsToSave = {};
      }

      const oldSalePrice = Number(existing.salePrice || 0);
      const newSalePrice = Number(salePrice);
      if (data.salePrice !== undefined && newSalePrice !== oldSalePrice && !isNaN(newSalePrice)) {
        let existingPriceHistory = Array.isArray(specsToSave.priceHistory) ? [...specsToSave.priceHistory] : [];
        const nowIso = new Date().toISOString();
        if (existingPriceHistory.length > 0 && !existingPriceHistory[0].effectiveTo) {
          existingPriceHistory[0].effectiveTo = nowIso;
        } else if (existingPriceHistory.length === 0 && oldSalePrice > 0) {
          existingPriceHistory.push({
            revisionId: `REV-${existing.id.substring(0, 8)}-BASE`,
            effectiveFrom: existing.createdAt ? new Date(existing.createdAt).toISOString() : nowIso,
            effectiveTo: nowIso,
            oldPrice: oldSalePrice,
            newPrice: oldSalePrice,
            delta: 0,
            percentChange: '0.00%',
            changedByUserId: existing.createdBy || 'system',
            changedByUserName: 'Baseline Initial Price',
            reason: 'Initial catalog registration price'
          });
        }

        const editorUser = await tx.user.findUnique({ where: { id: req.user.id } }).catch(() => null);
        const editorName = editorUser ? editorUser.name : (req.user?.role || 'Admin');
        const delta = Number((newSalePrice - oldSalePrice).toFixed(2));
        const pct = oldSalePrice > 0 ? `${(((newSalePrice - oldSalePrice) / oldSalePrice) * 100).toFixed(2)}%` : '+100.00%';

        existingPriceHistory.unshift({
          revisionId: `REV-${Date.now()}`,
          effectiveFrom: nowIso,
          effectiveTo: null,
          oldPrice: oldSalePrice,
          newPrice: newSalePrice,
          delta,
          percentChange: delta >= 0 ? `+${pct.replace(/^\+/, '')}` : pct,
          changedByUserId: req.user.id,
          changedByUserName: editorName,
          reason: req.body.priceChangeReason || req.body.reason || 'Catalog product price updated'
        });

        specsToSave.priceHistory = existingPriceHistory;
      }

      // 1. Update product
      const updatedProduct = await tx.finishedProduct.update({
        where: { id },
        data: {
          code: updateCode,
          name: data.name ? data.name.trim().toUpperCase() : data.name,
          categoryId: data.categoryId,
          unitId: resolvedUomId,
          stockMethod: data.stockMethod,
          totalRawMaterialCost,
          totalNonInventoryCost,
          totalCost,
          profitMargin: data.profitMargin,
          cgst: data.cgst,
          sgst: data.sgst,
          igst: data.igst,
          salePrice,
          openingStock: data.openingStock,
          alertLevel: data.alertLevel,
          minOrderQty: data.minOrderQty !== undefined ? data.minOrderQty : (existing.minOrderQty ?? 1),
          expectedOutput: data.expectedOutput || null,
          sopSteps: data.sopSteps || null,
          isSopLocked: data.isSopLocked !== undefined ? data.isSopLocked : (data.sopSteps && data.sopSteps.length > 0 ? true : false),
          sopHistory: updatedSopHistory,
          imageUrl: data.imageUrl || null,
          // Classification & Dynamic Specs
          subcategoryId: data.subcategoryId !== undefined ? data.subcategoryId : existing.subcategoryId,
          sku: data.sku !== undefined ? (data.sku ? String(data.sku).trim().toUpperCase() : null) : existing.sku,
          barcode: data.barcode !== undefined ? (data.barcode ? String(data.barcode).trim().toUpperCase() : null) : existing.barcode,
          specifications: specsToSave,
          customAttributes: data.customAttributes !== undefined ? data.customAttributes : existing.customAttributes,
          // Universal Core Attributes
          brand: data.brand !== undefined ? (data.brand ? String(data.brand).trim().toUpperCase() : null) : existing.brand,
          productName: data.productName !== undefined ? (data.productName ? String(data.productName).trim().toUpperCase() : (data.name ? data.name.trim().toUpperCase() : '')) : (existing.productName || existing.name),
          categoryPathText: data.categoryPathText !== undefined ? (data.categoryPathText ? String(data.categoryPathText).trim().toUpperCase() : null) : existing.categoryPathText,
          description: data.description !== undefined ? (data.description ? String(data.description).trim() : null) : existing.description,
          dimensionLength: data.dimensionLength !== undefined ? (data.dimensionLength !== '' && data.dimensionLength !== null ? Number(data.dimensionLength) : null) : existing.dimensionLength,
          dimensionWidth: data.dimensionWidth !== undefined ? (data.dimensionWidth !== '' && data.dimensionWidth !== null ? Number(data.dimensionWidth) : null) : existing.dimensionWidth,
          dimensionHeight: data.dimensionHeight !== undefined ? (data.dimensionHeight !== '' && data.dimensionHeight !== null ? Number(data.dimensionHeight) : null) : existing.dimensionHeight,
          dimensionUnit: data.dimensionUnit !== undefined ? (data.dimensionUnit || 'cm') : existing.dimensionUnit,
          weightValue: data.weightValue !== undefined ? (data.weightValue !== '' && data.weightValue !== null ? Number(data.weightValue) : null) : existing.weightValue,
          weightUnit: data.weightUnit !== undefined ? (data.weightUnit || 'kg') : existing.weightUnit,
          material: data.material !== undefined ? (data.material ? String(data.material).trim().toUpperCase() : null) : existing.material,
          color: data.color !== undefined ? (data.color ? String(data.color).trim().toUpperCase() : null) : existing.color,
          size: data.size !== undefined ? (data.size ? String(data.size).trim().toUpperCase() : null) : existing.size,
          modelNumber: data.modelNumber !== undefined ? (data.modelNumber ? String(data.modelNumber).trim().toUpperCase() : null) : existing.modelNumber,
          upcEan: data.upcEan !== undefined ? (data.upcEan ? String(data.upcEan).trim() : null) : existing.upcEan,
          countryOfOrigin: data.countryOfOrigin !== undefined ? (data.countryOfOrigin ? String(data.countryOfOrigin).trim().toUpperCase() : null) : existing.countryOfOrigin,
          warranty: data.warranty !== undefined ? (data.warranty ? String(data.warranty).trim() : null) : existing.warranty,
          keyFeatures: data.keyFeatures !== undefined ? (data.keyFeatures ? String(data.keyFeatures).trim() : null) : existing.keyFeatures
        }
      });

      // 2. Recreate BOM
      await tx.productBOM.deleteMany({ where: { productId: id } });
      if (data.bom.length > 0) {
        await tx.productBOM.createMany({
          data: data.bom.map(b => ({
            productId: id,
            rmId: b.rmId,
            consumptionPerUnit: b.consumption,
            unitPrice: b.unitPrice,
            totalCost: b.totalCost
          }))
        });
      }

      // 3. Recreate Non-Inventory costs
      await tx.productNonInventoryCost.deleteMany({ where: { productId: id } });
      if (data.nonInventoryCosts.length > 0) {
        await tx.productNonInventoryCost.createMany({
          data: data.nonInventoryCosts.map(n => ({
            productId: id,
            itemId: n.itemId,
            cost: n.cost
          }))
        });
      }

      // 4. Recreate Stages
      await tx.productStage.deleteMany({ where: { productId: id } });
      if (data.stages.length > 0) {
        const stageRecords = [];
        for (let idx = 0; idx < data.stages.length; idx++) {
          const s = data.stages[idx];
          const resolvedId = await resolveStageId(tx, s.stageId);
          if (resolvedId) {
            stageRecords.push({
              productId: id,
              stageId: resolvedId,
              months: s.months,
              days: s.days,
              hours: s.hours,
              minutes: s.minutes,
              sortOrder: s.sortOrder !== undefined ? s.sortOrder : idx
            });
          }
        }
        if (stageRecords.length > 0) {
          await tx.productStage.createMany({ data: stageRecords });
        }
      }

      // Write action to Audit Log
      await tx.auditLog.create({
        data: {
          userId: req.user.id,
          action: 'UPDATE_PRODUCT_SOP',
          tableName: 'products',
          recordId: id,
          oldValue: {
            expectedOutput: existing.expectedOutput,
            sopSteps: existing.sopSteps
          },
          newValue: {
            expectedOutput: data.expectedOutput,
            sopSteps: data.sopSteps
          },
          ip: req.ip || '127.0.0.1'
        }
      });

      return updatedProduct;
    });

    await emitActivityNotification({
      type: 'PRODUCT_UPDATED',
      req,
      referenceType: 'PRODUCT',
      referenceId: id,
      message: `Finished Product "${product?.name || id}" updated.`,
      metadata: { productId: id, name: product?.name },
    });

    res.json(product);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const formatted = formatZodError(error);
      console.warn('[ZOD VALIDATION IN PUT PRODUCT]:', formatted);
      return res.status(400).json({ error: formatted, details: error.errors });
    }
    if (error.message && error.message.includes('not found')) {
      return res.status(404).json({ error: error.message });
    }
    const msg = String(error?.message || '');
    const isClientValidation =
      (Number(error?.statusCode) >= 400 && Number(error?.statusCode) < 500) ||
      /already in use|already exists|duplicate|required|invalid|must be/i.test(msg);
    if (isClientValidation) {
      console.warn('[PRODUCT UPDATE VALIDATION]:', msg);
      return res.status(Number(error?.statusCode) || 400).json({ error: msg || 'Failed to update product' });
    }
    console.error('\n[PRODUCT UPDATE ERROR]:', error);
    return res.status(400).json({ error: error.message || 'Failed to update product' });
  }
});

// DELETE /api/products/:id - Strict Reference Checking & Audit Logging
router.delete('/:id', authenticateToken, roleMiddleware(['MAIN_MASTER']), async (req, res, next) => {
  try {
    const id = req.params.id;
    const existing = await prisma.finishedProduct.findFirst({
      where: { id, deletedAt: null }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Product not found' });
    }

    // 1. Check Sales / Billing references (Customer Orders, Invoices, POS, Quotations)
    const orderItems = await prisma.customerOrderItem.findMany({
      where: { productId: id },
      include: {
        order: {
          select: { id: true, referenceNo: true, docNo: true, type: true, status: true }
        }
      }
    });

    // 2. Check Production Batches
    const batches = await prisma.productionBatchNew.findMany({
      where: { productId: id },
      select: { id: true, referenceNo: true, batchNo: true, status: true }
    });

    // 3. Check Stock Movements
    const stockMovements = await prisma.productStockMovement.findMany({
      where: { productId: id },
      select: { id: true, type: true, quantity: true },
      take: 5
    });

    // 4. Check Wastages
    const wastages = await prisma.productWastage.findMany({
      where: { productId: id },
      select: { id: true, referenceNo: true }
    });

    const orderRefs = [];
    const seenOrderNos = new Set();
    for (const item of orderItems) {
      if (item.order) {
        const orderNo = item.order.docNo || item.order.referenceNo || item.order.id;
        if (!seenOrderNos.has(orderNo)) {
          seenOrderNos.add(orderNo);
          orderRefs.push({
            id: item.order.id,
            referenceNo: orderNo,
            type: item.order.type || 'Sales Document',
            status: item.order.status
          });
        }
      }
    }

    const hasReferences = orderRefs.length > 0 || batches.length > 0 || stockMovements.length > 0 || wastages.length > 0;

    if (hasReferences) {
      const reasons = [];
      if (orderRefs.length > 0) {
        reasons.push(`${orderRefs.length} Sales/Billing document(s) [${orderRefs.map(o => `${o.referenceNo} (${o.type})`).slice(0, 5).join(', ')}${orderRefs.length > 5 ? '...' : ''}]`);
      }
      if (batches.length > 0) {
        reasons.push(`${batches.length} Production Batch(es) [${batches.map(b => b.referenceNo || b.batchNo).slice(0, 5).join(', ')}${batches.length > 5 ? '...' : ''}]`);
      }
      if (stockMovements.length > 0) {
        reasons.push(`Historical inventory movements`);
      }
      if (wastages.length > 0) {
        reasons.push(`${wastages.length} Product Wastage log(s)`);
      }

      return res.status(409).json({
        error: 'PRODUCT_IN_USE',
        message: `Cannot delete product "${existing.code || existing.sku || 'PROD'} - ${existing.name}" because it is already used in: ${reasons.join('; ')}.`,
        references: {
          orders: orderRefs,
          batches: batches.map(b => ({ referenceNo: b.referenceNo || b.batchNo, status: b.status })),
          stockMovementsCount: stockMovements.length,
          wastages: wastages.map(w => w.referenceNo)
        }
      });
    }

    // Safe to delete: Delete child records first in a transaction, then the finished product
    await prisma.$transaction([
      prisma.productBOM.deleteMany({ where: { productId: id } }),
      prisma.productNonInventoryCost.deleteMany({ where: { productId: id } }),
      prisma.productStage.deleteMany({ where: { productId: id } }),
      prisma.productStockLevel.deleteMany({ where: { productId: id } }),
      prisma.finishedProduct.delete({ where: { id } })
    ]);

    // Record in AuditLog
    try {
      let userId = req.user?.id;
      if (!userId) {
        const firstUser = await prisma.user.findFirst({ select: { id: true } });
        userId = firstUser ? firstUser.id : null;
      }
      if (userId) {
        await prisma.auditLog.create({
          data: {
            userId,
            action: 'DELETE_PRODUCT',
            tableName: 'products',
            recordId: id,
            oldValue: existing,
            newValue: { deleted: true },
            ip: req.ip || req.connection?.remoteAddress || '127.0.0.1'
          }
        });
      }
    } catch (auditErr) {
      console.error('[AuditLog Error]', auditErr.message);
    }

    await emitActivityNotification({
      type: 'PRODUCT_UPDATED',
      req,
      referenceType: 'PRODUCT',
      referenceId: id,
      message: `Finished Product "${existing?.name || id}" deleted.`,
      metadata: { productId: id, name: existing?.name, code: existing?.code },
    });

    res.status(200).json({ message: 'Product deleted successfully' });
  } catch (error) {
    if (error.code === 'P2003') {
      return res.status(409).json({
        error: 'PRODUCT_IN_USE',
        message: 'Cannot delete product because it is referenced by other database records.'
      });
    }
    next(error);
  }
});

/**
 * ─────────────────────────────────────────────────────────────────────────────
 * PRICE MANAGEMENT & SALES ORDER AUDIT INTELLIGENCE ENDPOINTS
 * ─────────────────────────────────────────────────────────────────────────────
 */

/**
 * GET /api/products/:id/price-history
 * Returns full chronological price revision history and all Quotations, 
 * Sales Orders, and Invoices created during each respective price period.
 */
router.get('/:id/price-history', authenticateToken, async (req, res, next) => {
  try {
    const { id } = req.params;
    const product = await prisma.finishedProduct.findFirst({
      where: { id, deletedAt: null },
      include: {
        category: true,
        unit: true,
        bom: {
          include: {
            rawMaterial: true
          }
        }
      }
    });

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const specs = (product.specifications && typeof product.specifications === 'object') ? product.specifications : {};
    let priceHistory = Array.isArray(specs.priceHistory) ? [...specs.priceHistory] : [];

    const currentPrice = Number(product.salePrice || 0);

    // If no history exists, generate baseline
    if (priceHistory.length === 0) {
      priceHistory = [{
        revisionId: `REV-${product.id.substring(0, 8)}-CURRENT`,
        effectiveFrom: product.createdAt ? new Date(product.createdAt).toISOString() : new Date().toISOString(),
        effectiveTo: null,
        oldPrice: currentPrice,
        newPrice: currentPrice,
        delta: 0,
        percentChange: '0.00%',
        changedByUserId: product.createdBy || 'system',
        changedByUserName: 'Baseline System Price',
        reason: 'Current master catalog selling price'
      }];
    }

    // Fetch all sales documents line items for this product
    const orderItems = await prisma.customerOrderItem.findMany({
      where: { productId: id },
      include: {
        order: {
          include: {
            customer: true,
            creator: true
          }
        },
        batchAllocations: true
      },
      orderBy: {
        order: { createdAt: 'desc' }
      }
    });

    // Map documents to revision periods
    const historyWithDocs = priceHistory.map(rev => {
      const revStart = new Date(rev.effectiveFrom).getTime();
      const revEnd = rev.effectiveTo ? new Date(rev.effectiveTo).getTime() : Infinity;

      const matchingItems = orderItems.filter(item => {
        if (!item.order?.createdAt) return false;
        const orderTime = new Date(item.order.createdAt).getTime();
        return orderTime >= revStart && orderTime <= revEnd;
      });

      let totalQty = 0;
      let totalRevenue = 0;
      let totalProfit = 0;
      let quotationsCount = 0;
      let ordersCount = 0;
      let invoicesCount = 0;

      const associatedDocuments = matchingItems.map(item => {
        const order = item.order;
        const qty = Number(item.quantity || 0);
        const unitPrice = Number(item.unitPrice || 0);
        const subtotal = Number(item.subtotal || (qty * unitPrice));
        const profit = Number(item.profit || 0);

        totalQty += qty;
        totalRevenue += subtotal;
        totalProfit += profit;

        const docNo = order.docNo || order.referenceNo || 'SO-000000';
        const typeRaw = String(order.type || order.orderMode || '').toUpperCase();
        const isSample = typeRaw === 'SAMPLE ORDER' || typeRaw === 'SAMPLE_ORDER' || typeRaw === 'SAMPLE' || Boolean(order.isSample) || docNo.startsWith('SMP');
        const isQuotation = !isSample && (typeRaw === 'QUOTATION' || docNo.startsWith('QT'));
        const isInvoice = !isSample && (typeRaw === 'INVOICE' || typeRaw === 'POS' || docNo.startsWith('INV'));
        const docType = isSample ? 'SAMPLE_ORDER' : (isQuotation ? 'QUOTATION' : (isInvoice ? 'INVOICE' : 'SALES_ORDER'));

        if (docType === 'QUOTATION') quotationsCount++;
        else if (docType === 'INVOICE') invoicesCount++;
        else if (docType === 'SALES_ORDER') ordersCount++;

        return {
          id: order.id,
          docNo,
          docType,
          orderStatus: order.status,
          paymentStatus: order.paymentStatus || 'PENDING',
          customerName: order.customerName || order.customer?.name || 'Valued Customer',
          customerPhone: order.customerPhone || order.customer?.phone || '-',
          createdAt: order.createdAt,
          quantity: qty,
          unitPrice,
          subtotal,
          profit,
          batchAllocations: item.batchAllocationsData || item.batchAllocations || []
        };
      });

      const avgRealizedPrice = totalQty > 0 ? Number((totalRevenue / totalQty).toFixed(2)) : Number(rev.newPrice);
      const avgMarginPercent = totalRevenue > 0 ? Number(((totalProfit / totalRevenue) * 100).toFixed(2)) : Number(product.profitMargin || 0);

      return {
        ...rev,
        summary: {
          totalQty,
          totalRevenue: Number(totalRevenue.toFixed(2)),
          totalProfit: Number(totalProfit.toFixed(2)),
          avgRealizedPrice,
          avgMarginPercent,
          counts: {
            quotations: quotationsCount,
            orders: ordersCount,
            invoices: invoicesCount,
            total: matchingItems.length
          }
        },
        associatedDocuments
      };
    });

    // Global summary across all historical revisions
    const allTotalQty = orderItems.reduce((s, i) => s + Number(i.quantity || 0), 0);
    const allTotalRev = orderItems.reduce((s, i) => s + Number(i.subtotal || 0), 0);
    const allTotalProfit = orderItems.reduce((s, i) => s + Number(i.profit || 0), 0);

    res.json({
      success: true,
      product: {
        id: product.id,
        code: product.code,
        name: product.name,
        categoryName: product.category?.name || 'Finished Product',
        uom: product.unit?.name || product.unit?.abbreviation || 'pcs',
        currentSalePrice: currentPrice,
        totalCost: Number(product.totalCost || 0),
        profitMargin: Number(product.profitMargin || 0),
        currentStock: Number(product.currentStock || 0)
      },
      kpi: {
        lifetimeUnitsSold: allTotalQty,
        lifetimeRevenue: Number(allTotalRev.toFixed(2)),
        lifetimeProfit: Number(allTotalProfit.toFixed(2)),
        avgRealizedMarginPercent: allTotalRev > 0 ? Number(((allTotalProfit / allTotalRev) * 100).toFixed(2)) : Number(product.profitMargin || 0),
        totalRevisions: historyWithDocs.length
      },
      revisions: historyWithDocs
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/products/:id/bom-cost-analysis
 * Fetches actual Purchase Order amounts and landed rates for all constituent 
 * Raw Materials in the product BOM, computing the live gross profit & margin %.
 */
router.get('/:id/bom-cost-analysis', authenticateToken, async (req, res, next) => {
  try {
    const { id } = req.params;
    const product = await prisma.finishedProduct.findFirst({
      where: { id, deletedAt: null },
      include: {
        bom: {
          include: {
            rawMaterial: {
              include: {
                category: true,
                uoms: true
              }
            }
          }
        },
        nonInventoryCosts: true
      }
    });

    if (!product) return res.status(404).json({ error: 'Product not found' });

    const currentSalePrice = Number(product.salePrice || 0);

    // Analyze each BOM line with latest PO purchase rates
    let liveBomCost = 0;
    const bomAnalysis = await Promise.all((product.bom || []).map(async (bomLine) => {
      const rm = bomLine.rawMaterial;
      if (!rm) {
        return {
          rawMaterialId: bomLine.rmId,
          rawMaterialCode: 'RM-UNKNOWN',
          rawMaterialName: 'Unlinked Material',
          consumptionPerUnit: Number(bomLine.consumptionPerUnit || 1),
          uom: 'unit',
          catalogRate: Number(bomLine.unitPrice || 0),
          poUnitRate: Number(bomLine.unitPrice || 0),
          costContribution: Number((Number(bomLine.consumptionPerUnit || 1) * Number(bomLine.unitPrice || 0)).toFixed(2)),
          latestPoRefNo: 'CATALOG',
          supplierName: 'Catalog Default',
          isPoMatched: false
        };
      }

      const consumption = Number(bomLine.consumptionPerUnit || 1);
      const catalogRate = Number(bomLine.unitPrice || rm.ratePerUnit || 0);

      // Query latest PO containing this raw material
      let poUnitRate = catalogRate;
      let poSupplier = 'Master Catalog Rate';
      let poRefNo = 'CATALOG';
      let poDate = null;
      let isPoMatched = false;

      try {
        const directPo = await prisma.rawMaterialPO.findFirst({
          where: {
            OR: [
              { rmId: rm.id },
              { rmId: rm.code }
            ],
            deletedAt: null
          },
          orderBy: { createdAt: 'desc' },
          include: { supplier: true, uom: true }
        });

        if (directPo) {
          const poQty = Number(directPo.quantity || 1);
          const poAmt = Number(directPo.amount || 0);
          poUnitRate = poQty > 0 && poAmt > 0 ? Number((poAmt / poQty).toFixed(2)) : catalogRate;
          poSupplier = directPo.supplier?.name || 'Direct PO Supplier';
          poRefNo = directPo.referenceNo || directPo.id.substring(0, 8);
          poDate = directPo.createdAt;
          isPoMatched = true;
        } else {
          // Check multi-item POs
          const allRecentPos = await prisma.rawMaterialPO.findMany({
            where: {
              items: { not: null },
              deletedAt: null
            },
            orderBy: { createdAt: 'desc' },
            take: 25,
            include: { supplier: true }
          });

          for (const po of allRecentPos) {
            if (Array.isArray(po.items)) {
              const matched = po.items.find(it => 
                it.id === rm.id || 
                it.rmId === rm.id || 
                it.rmId === rm.code ||
                (it.name && rm.name && it.name.trim().toLowerCase() === rm.name.trim().toLowerCase())
              );
              if (matched) {
                const itemRate = Number(matched.unitPrice || matched.rate || 0);
                if (itemRate > 0) {
                  poUnitRate = itemRate;
                  poSupplier = po.supplier?.name || 'PO Multi-Item Supplier';
                  poRefNo = po.referenceNo || po.id.substring(0, 8);
                  poDate = po.createdAt;
                  isPoMatched = true;
                  break;
                }
              }
            }
          }
        }
      } catch (poErr) {
        console.warn(`[PO Lookup Error for ${rm.name}]`, poErr.message);
      }

      const costContribution = Number((consumption * poUnitRate).toFixed(2));
      liveBomCost += costContribution;

      return {
        rawMaterialId: rm.id,
        rawMaterialCode: rm.code,
        rawMaterialName: rm.printName || rm.name,
        category: rm.category?.name || 'Raw Material',
        consumptionPerUnit: consumption,
        uom: rm.uoms?.[0]?.name || rm.uoms?.[0]?.abbreviation || 'kg',
        catalogRate,
        poUnitRate,
        costContribution,
        latestPoRefNo: poRefNo,
        latestPoDate: poDate,
        supplierName: poSupplier,
        isPoMatched
      };
    }));

    // Non-inventory overheads
    const nonInvTotal = (product.nonInventoryCosts || []).reduce((sum, n) => sum + Number(n.cost || 0), 0);
    const totalLiveCost = Number((liveBomCost + nonInvTotal).toFixed(2));
    const liveGrossProfit = Number((currentSalePrice - totalLiveCost).toFixed(2));
    const liveMarginPercent = currentSalePrice > 0 ? Number(((liveGrossProfit / currentSalePrice) * 100).toFixed(2)) : 0;

    res.json({
      success: true,
      productId: product.id,
      productCode: product.code,
      productName: product.name,
      currentSalePrice,
      catalogTotalCost: Number(product.totalCost || 0),
      liveBomCost: Number(liveBomCost.toFixed(2)),
      nonInventoryCost: nonInvTotal,
      totalLiveCost,
      liveGrossProfit,
      liveMarginPercent,
      bomItems: bomAnalysis
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PUT /api/products/:id/price
 * Dedicated endpoint to update product price, log audit revision with reason and user.
 */
router.put('/:id/price', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const { id } = req.params;
    const { newPrice, reason } = req.body;

    const numPrice = Number(newPrice);
    if (isNaN(numPrice) || numPrice < 0) {
      return res.status(400).json({ error: 'Valid positive newPrice is required' });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.finishedProduct.findFirst({
        where: { id, deletedAt: null }
      });
      if (!existing) throw new Error('Product not found');

      const oldSalePrice = Number(existing.salePrice || 0);
      let specs = (existing.specifications && typeof existing.specifications === 'object') ? { ...existing.specifications } : {};
      let priceHistory = Array.isArray(specs.priceHistory) ? [...specs.priceHistory] : [];

      const nowIso = new Date().toISOString();
      if (priceHistory.length > 0 && !priceHistory[0].effectiveTo) {
        priceHistory[0].effectiveTo = nowIso;
      } else if (priceHistory.length === 0 && oldSalePrice > 0) {
        priceHistory.push({
          revisionId: `REV-${existing.id.substring(0, 8)}-BASE`,
          effectiveFrom: existing.createdAt ? new Date(existing.createdAt).toISOString() : nowIso,
          effectiveTo: nowIso,
          oldPrice: oldSalePrice,
          newPrice: oldSalePrice,
          delta: 0,
          percentChange: '0.00%',
          changedByUserId: existing.createdBy || 'system',
          changedByUserName: 'Baseline Initial Price',
          reason: 'Initial catalog registration price'
        });
      }

      const editorUser = await tx.user.findUnique({ where: { id: req.user.id } }).catch(() => null);
      const editorName = editorUser ? editorUser.name : (req.user?.role || 'Admin');
      const delta = Number((numPrice - oldSalePrice).toFixed(2));
      const pct = oldSalePrice > 0 ? `${(((numPrice - oldSalePrice) / oldSalePrice) * 100).toFixed(2)}%` : '+100.00%';

      const newRev = {
        revisionId: `REV-${Date.now()}`,
        effectiveFrom: nowIso,
        effectiveTo: null,
        oldPrice: oldSalePrice,
        newPrice: numPrice,
        delta,
        percentChange: delta >= 0 ? `+${pct.replace(/^\+/, '')}` : pct,
        changedByUserId: req.user.id,
        changedByUserName: editorName,
        reason: reason || 'Product selling price updated'
      };

      priceHistory.unshift(newRev);
      specs.priceHistory = priceHistory;

      return await tx.finishedProduct.update({
        where: { id },
        data: {
          salePrice: numPrice,
          specifications: specs
        }
      });
    });

    res.json({
      success: true,
      message: `Price updated successfully from ₹${Number(updated.salePrice).toFixed(2)}`,
      product: updated
    });
  } catch (err) {
    next(err);
  }
});

/**
 * PATCH /api/products/:id/moq
 * Dedicated endpoint to update a product's Minimum Order Quantity (MOQ) for the B2B Customer Store.
 * Persists directly to PostgreSQL (products.minimum_order_qty) via Prisma.
 */
router.patch('/:id/moq', authenticateToken, roleMiddleware(['MAIN_MASTER', 'SUPERVISOR']), async (req, res, next) => {
  try {
    const { id } = req.params;
    const raw = req.body?.minOrderQty;
    if (raw === undefined || raw === null || String(raw).trim() === '') {
      return res.status(400).json({ error: 'Minimum order quantity is required and must be at least 1.' });
    }
    const numMoq = Number(raw);
    if (!Number.isFinite(numMoq) || numMoq < 1) {
      return res.status(400).json({ error: 'Minimum order quantity must be a valid number greater than or equal to 1.' });
    }
    const moq = Math.round(numMoq);

    const existing = await prisma.finishedProduct.findFirst({
      where: { id, deletedAt: null },
      select: { id: true, code: true, name: true, minOrderQty: true }
    });
    if (!existing) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const updated = await prisma.finishedProduct.update({
      where: { id },
      data: { minOrderQty: moq },
      select: { id: true, code: true, name: true, minOrderQty: true }
    });

    res.json({
      success: true,
      message: `Minimum order quantity updated to ${moq} for ${updated.code}`,
      product: {
        ...updated,
        minOrderQty: Math.max(1, Number(updated.minOrderQty || 1))
      }
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
