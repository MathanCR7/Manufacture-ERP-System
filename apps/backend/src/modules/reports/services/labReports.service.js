const { resolveDateRange } = require('../../../utils/dateRangePresets');
const { parseRmPoFinancials } = require('./supplierVendorReport.service');

const toNum = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const roundN = (v, decimals = 2) => {
  const f = 10 ** decimals;
  return Math.round((toNum(v) + Number.EPSILON) * f) / f;
};

const round2 = (v) => roundN(v, 2);

function toIsoDate(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function getMonthKey(val) {
  if (!val) return 'Unknown';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return 'Unknown';
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function computeGrnShareFinancials(grn, po, poGrnCountMap) {
  if (!po) {
    return { withoutTax: 0, gstTax: 0, otherCharges: 0, roundOff: 0, withTax: 0 };
  }
  const fin = parseRmPoFinancials(po);
  const grnCountForPo = poGrnCountMap.get(po.id) || 1;
  if (grnCountForPo <= 1) {
    return {
      withoutTax: fin.exclTax,
      gstTax: fin.tax,
      otherCharges: fin.otherCharges,
      roundOff: fin.roundOff,
      withTax: fin.withTax,
    };
  }

  // Proportion value by received quantity share when a PO is split across multiple GRNs
  const poQty = toNum(po.quantity) > 0
    ? toNum(po.quantity)
    : (Array.isArray(po.items) ? po.items.reduce((s, it) => s + toNum(it.quantity), 0) : 0);
  const grnQty = (grn.items || []).reduce((s, it) => s + toNum(it.actualReceivedQty), 0);
  const ratio = poQty > 0 ? Math.min(1, Math.max(0, grnQty / poQty)) : 1 / grnCountForPo;

  return {
    withoutTax: round2(fin.exclTax * ratio),
    gstTax: round2(fin.tax * ratio),
    otherCharges: round2(fin.otherCharges * ratio),
    roundOff: round2(fin.roundOff * ratio),
    withTax: round2(fin.withTax * ratio),
  };
}

function computeLabInventoryStatus(item, now = new Date()) {
  if (item.expiryDate && new Date(item.expiryDate) <= now) return 'EXPIRED';
  if (toNum(item.currentStock) <= 0) return 'CRITICAL';
  if (toNum(item.currentStock) <= toNum(item.minimumStockLevel)) return 'LOW_STOCK';
  return 'SUFFICIENT';
}

function normalizeQcStatus(rawResult, rawAction, rawQcStatus) {
  const res = String(rawResult || '').trim().toLowerCase();
  const act = String(rawAction || '').trim().toLowerCase();
  const qcs = String(rawQcStatus || '').trim().toUpperCase();
  if (res === 'pass' || res === 'passed' || act === 'approved' || qcs === 'APPROVED') return 'APPROVED';
  if (res === 'partial' || res === 'partial pass') return 'PARTIAL';
  if (res === 'fail' || res === 'failed' || act === 'rejected' || qcs === 'REJECTED') return 'REJECTED';
  if (qcs === 'EXEMPT') return 'EXEMPT';
  return 'PENDING';
}

function summarizeCategoryParams(paramsObj) {
  if (!paramsObj || typeof paramsObj !== 'object') return '—';
  const entries = Object.entries(paramsObj).filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '');
  if (entries.length === 0) return '—';
  return entries
    .map(([k, v]) => {
      if (typeof v === 'object') {
        const val = v.value ?? v.reading ?? v.result ?? JSON.stringify(v);
        return `${k}: ${val}`;
      }
      return `${k}: ${v}`;
    })
    .join(' | ');
}

/**
 * Builds the comprehensive `/reports/lab-reports` payload unifying:
 * 1. `/grn/list` GRN receipts, lab exemptions, short deliveries & GST-split valuation
 * 2. `/lab/pending` & `/lab/results` pending RM test queue & completed GRN/legacy RM lab results
 * 3. `/lab/rm-lab-category` RM lab inspection categories & parameter rules
 * 4. `/lab-inventory/list` & `/lab-inventory/use` lab reagent/consumable inventory & test usage logs
 * 5. `/production/qc-queue` production QC test evaluations, pending queue, batch & day QC dispositions
 */
async function buildLabReports(
  prisma,
  {
    fetchedAt = new Date().toISOString(),
    datePreset = 'all',
    startDate = null,
    endDate = null,
  } = {}
) {
  const safeQuery = (label, promise, fallback = []) =>
    Promise.resolve(promise).catch((err) => {
      console.warn(`[labReports] ${label} failed:`, err?.message || err);
      return fallback;
    });

  const normalizedPreset = String(datePreset || 'all').trim().toLowerCase() || 'all';
  const dateRange = resolveDateRange(normalizedPreset, startDate, endDate);
  const isAllTime = dateRange.preset === 'all';
  const inDateScope = (dt) => {
    if (isAllTime) return true;
    if (!dt) return false;
    const d = new Date(dt);
    if (Number.isNaN(d.getTime())) return false;
    return d >= dateRange.startDate && d <= dateRange.endDate;
  };

  const [
    grnsRaw,
    labCategoriesRaw,
    labInventoryItemsRaw,
    labInventoryUsagesRaw,
    legacyRmTestsRaw,
    productionQcTestsNewRaw,
    legacyProductionQcTestsRaw,
    productionBatchesRaw,
    extraBatchColsRaw,
    dayRowsRaw,
    outputRowsRaw,
    finishedLotsRaw,
  ] = await Promise.all([
    safeQuery(
      'gRNReceive',
      prisma.gRNReceive.findMany({
        where: { po: { status: { notIn: ['PENDING', 'DELETED'] } } },
        orderBy: { receivedDate: 'desc' },
        include: {
          items: true,
          po: {
            select: {
              id: true,
              referenceNo: true,
              name: true,
              status: true,
              quantity: true,
              amount: true,
              subtotal: true,
              orderTax: true,
              cgst: true,
              sgst: true,
              igst: true,
              otherCharges: true,
              shipping: true,
              discount: true,
              grandTotal: true,
              items: true,
              supplier: { select: { id: true, name: true, gstin: true } },
              uom: { select: { name: true, abbreviation: true } },
            },
          },
          receiver: { select: { id: true, name: true } },
          inventoryBatches: {
            select: { id: true, batchNumber: true, receivedQty: true, sampleQty: true, netQty: true, wastedQty: true, status: true, expiryDate: true },
          },
          purchaseReturns: { select: { id: true, referenceNo: true, returnQty: true, status: true } },
          labTest: {
            include: {
              tester: { select: { id: true, name: true } },
              rmLabCategory: { select: { id: true, name: true, code: true } },
              testResults: true,
              labUsages: {
                include: { labItem: { select: { id: true, name: true, uom: true, itemCategory: true } } },
              },
            },
          },
        },
      }),
      []
    ),
    safeQuery(
      'rMLabCategory',
      prisma.rMLabCategory.findMany({
        orderBy: { name: 'asc' },
        include: {
          requiredResults: true,
          _count: { select: { grnLabTests: true } },
        },
      }),
      []
    ),
    safeQuery(
      'labInventoryItem',
      prisma.labInventoryItem.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          adder: { select: { id: true, name: true } },
          usages: { select: { id: true, quantityUsed: true, dateUsed: true } },
        },
      }),
      []
    ),
    safeQuery(
      'labInventoryUsage',
      prisma.labInventoryUsage.findMany({
        orderBy: { dateUsed: 'desc' },
        include: {
          labItem: { select: { id: true, name: true, uom: true, itemCategory: true } },
          user: { select: { id: true, name: true } },
          labTest: {
            include: {
              grn: { select: { id: true, referenceNo: true } },
              testResults: { select: { rmId: true, rmName: true, passed: true, needTesting: true } },
            },
          },
        },
      }),
      []
    ),
    safeQuery(
      'labRMTest',
      prisma.labRMTest.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, name: true } },
        },
      }),
      []
    ),
    safeQuery(
      'labProductionTestNew',
      prisma.labProductionTestNew.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          batch: {
            select: {
              id: true,
              referenceNo: true,
              batchNo: true,
              status: true,
              productionType: true,
              quantity: true,
              goodQuantity: true,
              rejectedQuantity: true,
              scrapQuantity: true,
              qcStatus: true,
              subTotal: true,
              cgst: true,
              sgst: true,
              igst: true,
              grandTotal: true,
              totalCost: true,
              costPerUnit: true,
              product: { select: { id: true, code: true, name: true, unit: { select: { abbreviation: true, name: true } } } },
            },
          },
          tester: { select: { id: true, name: true } },
        },
      }),
      []
    ),
    safeQuery(
      'labProductionTest',
      prisma.labProductionTest.findMany({
        orderBy: { createdAt: 'desc' },
        include: {
          batch: { select: { id: true, rmId: true, estimatedQty: true, actualRmUsed: true, status: true } },
          user: { select: { id: true, name: true } },
        },
      }),
      []
    ),
    safeQuery(
      'productionBatchNew',
      prisma.productionBatchNew.findMany({
        where: { deletedAt: null },
        orderBy: { updatedAt: 'desc' },
        select: {
          id: true,
          referenceNo: true,
          batchNo: true,
          status: true,
          productionType: true,
          startDate: true,
          completeDate: true,
          mfd: true,
          expiryDate: true,
          expiryDays: true,
          quantity: true,
          goodQuantity: true,
          rejectedQuantity: true,
          scrapQuantity: true,
          qcStatus: true,
          quarantineStock: true,
          labTestRequired: true,
          subTotal: true,
          cgst: true,
          sgst: true,
          igst: true,
          grandTotal: true,
          totalCost: true,
          costPerUnit: true,
          updatedAt: true,
          createdAt: true,
          product: {
            select: {
              id: true,
              code: true,
              name: true,
              category: { select: { name: true } },
              unit: { select: { abbreviation: true, name: true } },
            },
          },
        },
      }),
      []
    ),
    prisma.$queryRawUnsafe
      ? safeQuery(
          'production_batches_extra',
          prisma.$queryRawUnsafe(
            `SELECT id, qc_status, quarantine_stock, lab_test_required, expiry_days, mfd FROM production_batches WHERE deleted_at IS NULL`
          ),
          []
        )
      : [],
    prisma.$queryRawUnsafe
      ? safeQuery(
          'production_batch_days',
          prisma.$queryRawUnsafe(
            `SELECT id, batch_id, day_no, day_label, production_date, day_batch_code, status, qc_status, lab_test_required, total_output_qty, total_rejected_qty, base_rm_cost, product_rm_cost, day_grand_total FROM production_batch_days ORDER BY production_date DESC, day_no ASC`
          ),
          []
        )
      : [],
    prisma.$queryRawUnsafe
      ? safeQuery(
          'production_batch_day_outputs',
          prisma.$queryRawUnsafe(
            `SELECT id, batch_id, day_id, day_no, product_id, product_name, uom, product_batch_no, product_serial_no, theoretical_qty, actual_yield, reject_output, total_cost, unit_cost, qc_status, lab_test_required FROM production_batch_day_outputs`
          ),
          []
        )
      : [],
    prisma.$queryRawUnsafe
      ? safeQuery(
          'finished_product_stock_lots',
          prisma.$queryRawUnsafe(
            `SELECT id, product_id, batch_id, production_batch_id, day_no, product_batch_no, qc_status, is_sellable, initial_qty, remaining_qty, unit_cost, expiry_date FROM finished_product_stock_lots`
          ).catch(() =>
            prisma.$queryRawUnsafe(
              `SELECT id, product_id, batch_id, day_no, product_batch_no, qc_status, is_sellable, initial_qty, remaining_qty, unit_cost, expiry_date FROM finished_product_stock_lots`
            )
          ),
          []
        )
      : [],
  ]);

  const now = new Date();
  const categoryNameById = new Map((labCategoriesRaw || []).map((c) => [c.id, c.name]));

  // Count GRNs per PO so multi-GRN POs apportion tax & value cleanly
  const poGrnCountMap = new Map();
  for (const g of grnsRaw || []) {
    if (g.poId) poGrnCountMap.set(g.poId, (poGrnCountMap.get(g.poId) || 0) + 1);
  }

  // ── 1. Normalize GRNs (/grn/list) & extract RM Lab Pending (/lab/pending) + Results (/lab/results) ──
  const allGrns = (grnsRaw || []).map((g) => {
    const items = Array.isArray(g.items) ? g.items : [];
    const invBatches = Array.isArray(g.inventoryBatches) ? g.inventoryBatches : [];
    const poFin = computeGrnShareFinancials(g, g.po, poGrnCountMap);

    const isExempt = Boolean(g.isExempt) || (items.length > 0 && items.every((i) => i.labTestRequired === false));
    const effectiveStatus = String(g.status || 'PENDING_LAB').toUpperCase();
    const effectiveInventoryStatus =
      effectiveStatus === 'LAB_APPROVED' || g.inventoryStatus === 'UPLOADED'
        ? 'UPLOADED'
        : g.inventoryStatus || 'NOT_UPLOADED';

    const expectedQty = round2(items.reduce((s, it) => s + toNum(it.expectedQty), 0));
    const receivedQty = round2(items.reduce((s, it) => s + toNum(it.actualReceivedQty), 0));
    const rejectedQty = round2(items.reduce((s, it) => s + toNum(it.rejectedQty), 0));
    const returnQty = round2(items.reduce((s, it) => s + toNum(it.returnQty), 0));
    const batchSampleQty = round2(invBatches.reduce((s, b) => s + toNum(b.sampleQty), 0));
    const sampleQty = round2(Math.max(toNum(g.labTest?.sampleQty), batchSampleQty));
    const isShortDelivery = Boolean(g.isShortDelivery) || (expectedQty > 0 && receivedQty < expectedQty);

    const materialNames =
      items.length > 0
        ? items.map((it) => it.rmName).filter(Boolean).join(', ')
        : g.po?.name || 'Raw Material';
    const materialCodes =
      items.length > 0 ? items.map((it) => it.rmId).filter(Boolean).join(', ') : g.po?.rmId || '';

    const lt = g.labTest || null;
    const testResults = Array.isArray(lt?.testResults) ? lt.testResults : [];
    const testedItems = testResults.filter((tr) => tr.needTesting !== false);
    const exemptItems = testResults.filter((tr) => tr.needTesting === false);

    return {
      id: g.id,
      referenceNo: g.referenceNo,
      poId: g.poId,
      poReference: g.po?.referenceNo || '—',
      poStatus: String(g.po?.status || '—').toUpperCase(),
      supplierId: g.po?.supplier?.id || null,
      supplierName: g.po?.supplier?.name || 'Local Purchase',
      receivedDate: toIsoDate(g.receivedDate || g.createdAt),
      createdAt: toIsoDate(g.createdAt),
      invoiceNumber: g.invoiceNumber || '—',
      challanNumber: g.challanNumber || '—',
      receivedBy: g.receiver?.name || 'Staff',
      deliveryType: g.deliveryType || 'FULL',
      isShortDelivery,
      isExempt,
      status: effectiveStatus,
      inventoryStatus: effectiveInventoryStatus,
      itemCount: items.length || 1,
      materialCodes,
      materialNames,
      expectedQty,
      receivedQty,
      rejectedQty,
      returnQty,
      sampleQty,
      uom: g.po?.uom?.abbreviation || g.po?.uom?.name || '',
      withoutTax: poFin.withoutTax,
      gstTax: poFin.gstTax,
      otherCharges: poFin.otherCharges,
      roundOff: poFin.roundOff,
      withTax: poFin.withTax,
      hasLabTest: Boolean(lt),
      labTestId: lt?.id || null,
      labTestStatus: lt?.status || (isExempt ? 'EXEMPT' : effectiveStatus === 'PENDING_LAB' ? 'PENDING' : '—'),
      overallDecision: lt?.overallDecision || (isExempt ? 'EXEMPT' : effectiveStatus === 'PENDING_LAB' ? 'PENDING' : '—'),
      testedBy: lt?.tester?.name || '—',
      labCategoryName: lt?.rmLabCategory?.name || '—',
      testedItemsCount: testedItems.length,
      exemptItemsCount: exemptItems.length,
      purchaseReturnCount: (g.purchaseReturns || []).length,
      _rawItems: items,
      _rawLabTest: lt,
      _po: g.po,
    };
  });

  const scopedGrns = allGrns.filter((g) => inDateScope(g.receivedDate || g.createdAt));

  // Pending RM Lab Queue (/lab/pending) matching PendingLabTestsPage.jsx & /grn/lab-tests rules (includes LAB_RESAMPLE)
  const pendingRmTests = scopedGrns
    .filter(
      (g) =>
        ['PENDING_LAB', 'LAB_RESAMPLE'].includes(g.status) &&
        !g.isExempt &&
        !['PENDING', 'DRAFT', 'DELETED'].includes(g.poStatus)
    )
    .map((g) => {
      const ageMs = now.getTime() - new Date(g.createdAt || g.receivedDate || now).getTime();
      const ageHours = round2(Math.max(0, ageMs / (1000 * 60 * 60)));
      return {
        id: g.id,
        grnId: g.id,
        referenceNo: g.referenceNo,
        poReference: g.poReference,
        supplierName: g.supplierName,
        receivedDate: g.receivedDate,
        receivedBy: g.receivedBy,
        itemCount: g.itemCount,
        materialCodes: g.materialCodes,
        materialNames: g.materialNames,
        receivedQty: g.receivedQty,
        uom: g.uom,
        withoutTax: g.withoutTax,
        gstTax: g.gstTax,
        withTax: g.withTax,
        ageHours,
        isUrgent: ageHours > 24,
        status: g.status,
      };
    });

  // Completed RM Lab Tests (/lab/results)
  const rmLabResults = [];
  const rmLabResultItems = [];

  for (const g of allGrns) {
    if (!g._rawLabTest) continue;
    const lt = g._rawLabTest;
    const testDate = lt.approvedAt || lt.createdAt || g.receivedDate;
    if (!inDateScope(testDate)) continue;

    const testResults = Array.isArray(lt.testResults) ? lt.testResults : [];
    const testedCount = testResults.filter((tr) => tr.needTesting !== false).length;
    const exemptCount = testResults.filter((tr) => tr.needTesting === false).length;
    const passedItemsCount = testResults.filter((tr) => tr.passed).length;
    const failedItemsCount = testResults.filter((tr) => tr.passed === false).length;
    const decision = String(lt.overallDecision || lt.status || 'APPROVED').toUpperCase();

    rmLabResults.push({
      id: lt.id,
      grnId: g.id,
      grnReference: g.referenceNo,
      poReference: g.poReference,
      supplierName: g.supplierName,
      testedAt: toIsoDate(lt.createdAt),
      approvedAt: toIsoDate(lt.approvedAt),
      testedBy: lt.tester?.name || 'Lab Staff',
      rmLabCategoryName: lt.rmLabCategory?.name || 'Per-Item / General',
      status: String(lt.status || 'APPROVED').toUpperCase(),
      overallDecision: decision,
      totalMaterials: testResults.length || g.itemCount,
      testedCount,
      exemptCount,
      passedItemsCount,
      failedItemsCount,
      sampleQty: round2(lt.sampleQty),
      overrideReason: lt.overrideReason || '',
      labNotes: lt.labNotes || '',
      materialNames: testResults.map((tr) => tr.rmName).filter(Boolean).join(', ') || g.materialNames,
      chemicalUsagesCount: (lt.labUsages || []).length,
      withoutTax: g.withoutTax,
      gstTax: g.gstTax,
      withTax: g.withTax,
    });

    for (const tr of testResults) {
      rmLabResultItems.push({
        id: tr.id,
        labTestId: lt.id,
        grnId: g.id,
        grnReference: g.referenceNo,
        poReference: g.poReference,
        supplierName: g.supplierName,
        rmId: tr.rmId,
        rmName: tr.rmName,
        needTesting: tr.needTesting !== false,
        passed: Boolean(tr.passed),
        outcome: tr.needTesting === false ? 'EXEMPT_PASS' : tr.passed ? 'PASSED' : 'FAILED',
        overallDecision: decision,
        expiryDate: toIsoDate(tr.expiryDate),
        testedAt: toIsoDate(tr.createdAt || lt.createdAt),
        testedBy: lt.tester?.name || 'Lab Staff',
        rmLabCategoryName:
          categoryNameById.get(tr.rmLabCategoryId) || lt.rmLabCategory?.name || (tr.needTesting === false ? 'Exempt' : '—'),
        parametersSummary: summarizeCategoryParams(tr.categoryParams),
        testNotes: tr.testNotes || '',
      });
    }
  }

  // Legacy LabRMTest records (if any)
  const scopedLegacyRmTests = (legacyRmTestsRaw || [])
    .filter((t) => inDateScope(t.createdAt))
    .map((t) => ({
      id: t.id,
      rmId: t.rmId,
      decision: String(t.decision || 'PASS').toUpperCase(),
      fat: round2(t.fat),
      protein: round2(t.protein),
      carbs: round2(t.carbs),
      moisture: round2(t.moisture),
      acidity: round2(t.acidity),
      snf: t.snf != null ? round2(t.snf) : null,
      notes: t.notes || '',
      testedBy: t.user?.name || 'Lab Staff',
      createdAt: toIsoDate(t.createdAt),
    }));

  // ── 2. RM Lab Categories (/lab/rm-lab-category) ──
  const categoryResultCountMap = new Map();
  for (const item of rmLabResultItems) {
    const key = item.rmLabCategoryName;
    if (key && key !== '—' && key !== 'Exempt') {
      categoryResultCountMap.set(key, (categoryResultCountMap.get(key) || 0) + 1);
    }
  }

  const rmLabCategories = (labCategoriesRaw || []).map((c) => {
    const reqRules = Array.isArray(c.requiredResults) ? c.requiredResults : [];
    const labTestsArr = Array.isArray(c.labTests) ? c.labTests : [];
    return {
      id: c.id,
      code: c.code,
      name: c.name,
      status: String(c.status || 'ACTIVE').toUpperCase(),
      parameterCount: labTestsArr.length,
      labTests: labTestsArr,
      labTestsList: labTestsArr.join(', '),
      requiredRulesCount: reqRules.length,
      requiredRulesSummary:
        reqRules.length > 0
          ? reqRules
              .map((r) => {
                const range =
                  r.acceptableMin != null || r.acceptableMax != null
                    ? `${r.acceptableMin ?? ''}–${r.acceptableMax ?? ''} ${r.paramUnit || ''}`.trim()
                    : r.acceptableText || 'Check';
                return `${r.paramName}: ${range}`;
              })
              .join(' | ')
          : c.acceptableResults || '—',
      acceptableResults: c.acceptableResults || '',
      rmExamples: c.rmExamples || '—',
      grnTestsCount: toNum(c._count?.grnLabTests) + toNum(categoryResultCountMap.get(c.name)),
      updatedAt: toIsoDate(c.updatedAt),
    };
  });

  // ── 3. Lab Inventory & Usage (/lab-inventory/list & /lab-inventory/use) ──
  const labInventoryItems = (labInventoryItemsRaw || []).map((item) => {
    const computedStatus = computeLabInventoryStatus(item, now);
    const usages = Array.isArray(item.usages) ? item.usages : [];
    const totalUsedQty = round2(usages.reduce((s, u) => s + toNum(u.quantityUsed), 0));
    const daysToExpiry = item.expiryDate
      ? Math.ceil((new Date(item.expiryDate).getTime() - now.getTime()) / (1000 * 60 * 60 * 24))
      : null;

    return {
      id: item.id,
      name: item.name,
      itemCategory: String(item.itemCategory || 'CONSUMABLE').toUpperCase(),
      currentStock: round2(item.currentStock),
      minimumStockLevel: round2(item.minimumStockLevel),
      uom: item.uom || 'units',
      supplierName: item.supplierName || '—',
      invoiceNumber: item.invoiceNumber || '—',
      batchLotNumber: item.batchLotNumber || '—',
      storageCondition: item.storageCondition || 'ROOM_TEMP',
      purchaseDate: toIsoDate(item.purchaseDate),
      expiryDate: toIsoDate(item.expiryDate),
      daysToExpiry,
      status: computedStatus,
      usagesCount: usages.length,
      totalUsedQty,
      addedBy: item.adder?.name || 'Admin',
      createdAt: toIsoDate(item.createdAt),
    };
  });

  const labInventoryUsages = (labInventoryUsagesRaw || [])
    .filter((u) => inDateScope(u.dateUsed || u.createdAt))
    .map((u) => ({
      id: u.id,
      labItemId: u.labItemId,
      itemName: u.labItem?.name || 'Lab Item',
      itemCategory: String(u.labItem?.itemCategory || '—').toUpperCase(),
      uom: u.labItem?.uom || '',
      quantityUsed: round2(u.quantityUsed),
      dateUsed: toIsoDate(u.dateUsed || u.createdAt),
      usedBy: u.user?.name || 'Lab Staff',
      grnReference: u.labTest?.grn?.referenceNo || '—',
      testedMaterials:
        (u.labTest?.testResults || [])
          .filter((tr) => tr.needTesting !== false)
          .map((tr) => tr.rmName)
          .filter(Boolean)
          .join(', ') || '—',
    }));

  // ── 4. Production QC Queue, Formal QC Tests, Batch & Day QC Audit (/production/qc-queue) ──
  const extraByBatchId = new Map((extraBatchColsRaw || []).map((r) => [r.id, r]));
  const batchById = new Map((productionBatchesRaw || []).map((b) => [b.id, b]));
  const daysByBatchId = new Map();
  for (const d of dayRowsRaw || []) {
    if (!daysByBatchId.has(d.batch_id)) daysByBatchId.set(d.batch_id, []);
    daysByBatchId.get(d.batch_id).push(d);
  }
  const outputsByBatchId = new Map();
  for (const o of outputRowsRaw || []) {
    if (!outputsByBatchId.has(o.batch_id)) outputsByBatchId.set(o.batch_id, []);
    outputsByBatchId.get(o.batch_id).push(o);
  }

  // Formal evaluations in lab_production_test + legacy LabProductionTest
  const productionQcEvaluations = [
    ...(productionQcTestsNewRaw || [])
      .filter((t) => inDateScope(t.createdAt))
      .map((t) => {
        const status = normalizeQcStatus(t.result, t.action, null);
        const batch = t.batch;
        const tax = round2(toNum(batch?.cgst) + toNum(batch?.sgst) + toNum(batch?.igst));
        const withTax = round2(toNum(batch?.grandTotal) > 0 ? toNum(batch?.grandTotal) : toNum(batch?.totalCost || batch?.subTotal || 0) + tax);
        const exclTax = round2(Math.max(0, withTax - tax));
        return {
          id: t.id,
          source: 'PRODUCTION_QC',
          productionBatchId: t.productionBatchId,
          batchReference: batch?.referenceNo || '—',
          batchNo: batch?.batchNo || '—',
          productCode: batch?.product?.code || '—',
          productName: batch?.product?.name || 'Multi-SKU Run',
          result: t.result,
          action: t.action,
          status,
          qcNotes: t.qcNotes || (status === 'APPROVED' ? 'Cleared Standard' : 'Review Required'),
          qcParamsSummary: summarizeCategoryParams(t.qcParams),
          expiryDate: toIsoDate(t.expiryDate),
          testedBy: t.tester?.name || 'QC Officer',
          createdAt: toIsoDate(t.createdAt),
          goodQty: round2(batch?.goodQuantity || batch?.quantity || 0),
          rejectedQty: round2(batch?.rejectedQuantity || 0),
          withoutTax: exclTax,
          gstTax: tax,
          withTax,
        };
      }),
    ...(legacyProductionQcTestsRaw || [])
      .filter((t) => inDateScope(t.createdAt))
      .map((t) => {
        const status = normalizeQcStatus(t.decision, t.decision, null);
        return {
          id: t.id,
          source: 'LEGACY_PRODUCTION_QC',
          productionBatchId: t.batchId,
          batchReference: t.batch?.rmId || t.batchId.slice(0, 8),
          batchNo: '—',
          productCode: t.batch?.rmId || '—',
          productName: 'Legacy Production Batch',
          result: t.decision,
          action: t.decision,
          status,
          qcNotes: t.notes || '—',
          qcParamsSummary: summarizeCategoryParams(t.qcParams),
          expiryDate: toIsoDate(t.expiryDate),
          testedBy: t.user?.name || 'QC Officer',
          createdAt: toIsoDate(t.createdAt),
          goodQty: round2(t.batch?.actualRmUsed || t.batch?.estimatedQty || 0),
          rejectedQty: 0,
          withoutTax: 0,
          gstTax: 0,
          withTax: 0,
        };
      }),
  ];

  // Production Batch QC dispositions & live Pending QC Queue (matches GET /api/production/qc-queue)
  const productionBatchQcSummary = [];
  const productionQcQueue = [];

  for (const b of productionBatchesRaw || []) {
    const extra = extraByBatchId.get(b.id) || {};
    const days = daysByBatchId.get(b.id) || [];
    const outputs = outputsByBatchId.get(b.id) || [];

    const batchDate = b.completeDate || b.startDate || b.updatedAt || b.createdAt;
    const inScope = inDateScope(batchDate);

    const qcStatus = String(extra.qc_status || b.qcStatus || (extra.lab_test_required ? 'PENDING' : 'EXEMPT')).toUpperCase();
    const labTestRequired = Boolean(extra.lab_test_required ?? b.labTestRequired);
    const pendingDays = days.filter((d) => String(d.qc_status || '').toUpperCase() === 'PENDING');

    const dayGoodQty = round2(days.reduce((s, d) => s + toNum(d.total_output_qty), 0));
    const dayRejectedQty = round2(days.reduce((s, d) => s + toNum(d.total_rejected_qty), 0));
    const dayGrandCost = round2(days.reduce((s, d) => s + toNum(d.day_grand_total), 0));

    const outputGoodQty = dayGoodQty > 0 ? dayGoodQty : round2(toNum(b.goodQuantity) > 0 ? toNum(b.goodQuantity) : toNum(b.quantity));
    const outputRejectedQty = dayRejectedQty > 0 ? dayRejectedQty : round2(toNum(b.rejectedQuantity));
    const quarantineQty = round2(extra.quarantine_stock ?? b.quarantineStock ?? 0);

    const tax = round2(toNum(b.cgst) + toNum(b.sgst) + toNum(b.igst));
    const withTax = round2(toNum(b.grandTotal) > 0 ? toNum(b.grandTotal) : dayGrandCost > 0 ? dayGrandCost : toNum(b.totalCost || b.subTotal || 0) + tax);
    const exclTax = round2(Math.max(0, withTax - tax));

    const skuNames =
      outputs.length > 0
        ? Array.from(new Set(outputs.map((o) => o.product_name).filter(Boolean))).slice(0, 4).join(', ') +
          (outputs.length > 4 ? ` (+${outputs.length - 4})` : '')
        : b.product?.name || 'Multi-SKU Production';

    if (inScope) {
      productionBatchQcSummary.push({
        id: b.id,
        referenceNo: b.referenceNo,
        batchNo: b.batchNo || '—',
        productionType: b.productionType || 'STANDARD',
        batchStatus: b.status,
        qcStatus,
        labTestRequired,
        pendingDaysCount: pendingDays.length,
        daysCount: days.length,
        outputsCount: outputs.length,
        skuSummary: skuNames,
        uom: b.product?.unit?.abbreviation || 'pcs',
        plannedQty: round2(b.quantity),
        goodQty: outputGoodQty,
        rejectedQty: outputRejectedQty,
        scrapQty: round2(b.scrapQuantity),
        quarantineQty,
        withoutTax: exclTax,
        gstTax: tax,
        withTax,
        mfd: toIsoDate(extra.mfd || b.mfd || b.startDate),
        expiryDate: toIsoDate(b.expiryDate),
        updatedAt: toIsoDate(b.updatedAt),
      });
    }

    // Pending Queue rule exact match with GET /api/production/qc-queue
    const isBatchActiveForQueue = ['Lab Test In Progress', 'Completed'].includes(b.status) || pendingDays.length > 0;
    const isPendingQueueItem =
      isBatchActiveForQueue &&
      (pendingDays.length > 0 || !['EXEMPT', 'APPROVED', 'REJECTED'].includes(qcStatus));

    if (isPendingQueueItem && inScope) {
      productionQcQueue.push({
        id: b.id,
        referenceNo: b.referenceNo,
        batchNo: b.batchNo || '—',
        batchStatus: b.status,
        qcStatus: pendingDays.length > 0 ? 'PENDING_DAYS' : qcStatus,
        pendingDaysCount: pendingDays.length,
        pendingDayLabels: pendingDays.map((d) => d.day_label || `Day ${d.day_no}`).join(', ') || 'Full Batch',
        skuSummary: skuNames,
        plannedQty: round2(b.quantity),
        goodQty: outputGoodQty,
        quarantineQty,
        withoutTax: exclTax,
        gstTax: tax,
        withTax,
        updatedAt: toIsoDate(b.updatedAt),
      });
    }
  }

  // Day-level QC statuses & Stock lot QC statuses
  const scopedDays = (dayRowsRaw || []).filter((d) => inDateScope(d.production_date));
  const productionDayQcRows = scopedDays.map((d) => {
    const parent = batchById.get(d.batch_id);
    return {
      id: d.id,
      batchId: d.batch_id,
      batchReference: parent?.referenceNo || d.batch_id.slice(0, 8),
      dayNo: toNum(d.day_no),
      dayLabel: d.day_label || `Day ${d.day_no}`,
      dayBatchCode: d.day_batch_code || '—',
      productionDate: toIsoDate(d.production_date),
      dayStatus: d.status || 'COMPLETED',
      qcStatus: String(d.qc_status || (d.lab_test_required ? 'PENDING' : 'EXEMPT')).toUpperCase(),
      labTestRequired: Boolean(d.lab_test_required),
      goodQty: round2(d.total_output_qty),
      rejectedQty: round2(d.total_rejected_qty),
      baseRmCost: round2(d.base_rm_cost),
      productRmCost: round2(d.product_rm_cost),
      dayGrandTotal: round2(d.day_grand_total),
    };
  });

  // ── 5. Aggregates & KPIs ──
  const grnSummary = {
    totalGrns: scopedGrns.length,
    totalItems: scopedGrns.reduce((s, g) => s + g.itemCount, 0),
    exemptGrns: scopedGrns.filter((g) => g.isExempt).length,
    labRequiredGrns: scopedGrns.filter((g) => !g.isExempt).length,
    pendingLabGrns: scopedGrns.filter((g) => g.status === 'PENDING_LAB').length,
    approvedGrns: scopedGrns.filter((g) => g.status === 'LAB_APPROVED').length,
    rejectedGrns: scopedGrns.filter((g) => g.status === 'LAB_REJECTED').length,
    resampleGrns: scopedGrns.filter((g) => g.status === 'LAB_RESAMPLE').length,
    uploadedToInvCount: scopedGrns.filter((g) => g.inventoryStatus === 'UPLOADED').length,
    shortDeliveryCount: scopedGrns.filter((g) => g.isShortDelivery).length,
    totalExpectedQty: round2(scopedGrns.reduce((s, g) => s + g.expectedQty, 0)),
    totalReceivedQty: round2(scopedGrns.reduce((s, g) => s + g.receivedQty, 0)),
    totalRejectedQty: round2(scopedGrns.reduce((s, g) => s + g.rejectedQty, 0)),
    totalReturnQty: round2(scopedGrns.reduce((s, g) => s + g.returnQty, 0)),
    totalSampleQty: round2(scopedGrns.reduce((s, g) => s + g.sampleQty, 0)),
    withoutTax: round2(scopedGrns.reduce((s, g) => s + g.withoutTax, 0)),
    gstTax: round2(scopedGrns.reduce((s, g) => s + g.gstTax, 0)),
    otherCharges: round2(scopedGrns.reduce((s, g) => s + g.otherCharges, 0)),
    roundOff: round2(scopedGrns.reduce((s, g) => s + g.roundOff, 0)),
    withTax: round2(scopedGrns.reduce((s, g) => s + g.withTax, 0)),
    exemptValueWithTax: round2(scopedGrns.filter((g) => g.isExempt).reduce((s, g) => s + g.withTax, 0)),
    testedValueWithTax: round2(scopedGrns.filter((g) => !g.isExempt).reduce((s, g) => s + g.withTax, 0)),
  };

  const rmApprovedCount = rmLabResults.filter((r) => r.overallDecision === 'APPROVED').length;
  const rmRejectedCount = rmLabResults.filter((r) => r.overallDecision === 'REJECTED').length;
  const rmResampleCount = rmLabResults.filter((r) => r.overallDecision === 'NEED_SAMPLE').length;
  const rmEvaluatedTotal = rmApprovedCount + rmRejectedCount;
  const rmLabSummary = {
    pendingQueueCount: pendingRmTests.length,
    urgentPendingCount: pendingRmTests.filter((p) => p.isUrgent).length,
    completedTestsCount: rmLabResults.length,
    totalResultItems: rmLabResultItems.length,
    testedMaterialsCount: rmLabResultItems.filter((r) => r.needTesting).length,
    exemptMaterialsCount: rmLabResultItems.filter((r) => !r.needTesting).length,
    approvedCount: rmApprovedCount,
    rejectedCount: rmRejectedCount,
    resampleCount: rmResampleCount,
    passRatePct: rmEvaluatedTotal > 0 ? round2((rmApprovedCount / rmEvaluatedTotal) * 100) : rmLabResults.length > 0 ? 100 : 0,
    sampleQtyTotal: round2(rmLabResults.reduce((s, r) => s + r.sampleQty, 0)),
    testedGrnWithoutTax: round2(rmLabResults.reduce((s, r) => s + r.withoutTax, 0)),
    testedGrnGstTax: round2(rmLabResults.reduce((s, r) => s + r.gstTax, 0)),
    testedGrnWithTax: round2(rmLabResults.reduce((s, r) => s + r.withTax, 0)),
    legacyTestsCount: scopedLegacyRmTests.length,
  };

  const categorySummary = {
    totalCategories: rmLabCategories.length,
    activeCategories: rmLabCategories.filter((c) => c.status === 'ACTIVE').length,
    inactiveCategories: rmLabCategories.filter((c) => c.status !== 'ACTIVE').length,
    totalParametersDefined: rmLabCategories.reduce((s, c) => s + c.parameterCount, 0),
    requiredSpecRulesCount: rmLabCategories.reduce((s, c) => s + c.requiredRulesCount, 0),
  };

  const labInventorySummary = {
    totalItems: labInventoryItems.length,
    totalStockQty: round2(labInventoryItems.reduce((s, i) => s + i.currentStock, 0)),
    sufficientCount: labInventoryItems.filter((i) => i.status === 'SUFFICIENT').length,
    lowStockCount: labInventoryItems.filter((i) => i.status === 'LOW_STOCK').length,
    criticalCount: labInventoryItems.filter((i) => i.status === 'CRITICAL').length,
    expiredCount: labInventoryItems.filter((i) => i.status === 'EXPIRED').length,
    alertCount: labInventoryItems.filter((i) => ['LOW_STOCK', 'CRITICAL', 'EXPIRED'].includes(i.status)).length,
    totalUsagesCount: labInventoryUsages.length,
    totalQuantityConsumed: round2(labInventoryUsages.reduce((s, u) => s + u.quantityUsed, 0)),
  };

  const prodPassed = productionQcEvaluations.filter((e) => e.status === 'APPROVED').length;
  const prodFailed = productionQcEvaluations.filter((e) => e.status === 'REJECTED').length;
  const prodPartial = productionQcEvaluations.filter((e) => e.status === 'PARTIAL').length;
  const prodEvalTotal = prodPassed + prodFailed + prodPartial;
  const exemptBatchesCount = productionBatchQcSummary.filter((b) => b.qcStatus === 'EXEMPT').length;
  const approvedBatchesCount = productionBatchQcSummary.filter((b) => b.qcStatus === 'APPROVED').length;
  const rejectedBatchesCount = productionBatchQcSummary.filter((b) => b.qcStatus === 'REJECTED').length;

  const productionQcSummary = {
    pendingQueueCount: productionQcQueue.length,
    evaluatedTestsCount: productionQcEvaluations.length,
    passedCount: prodPassed,
    failedCount: prodFailed,
    partialCount: prodPartial,
    passRatePct: prodEvalTotal > 0 ? round2((prodPassed / prodEvalTotal) * 100) : 100,
    totalBatchesCount: productionBatchQcSummary.length,
    exemptBatchesCount,
    approvedBatchesCount,
    rejectedBatchesCount,
    pendingBatchesCount: productionBatchQcSummary.filter((b) => !['EXEMPT', 'APPROVED', 'REJECTED'].includes(b.qcStatus)).length,
    totalDaysCount: productionDayQcRows.length,
    exemptDaysCount: productionDayQcRows.filter((d) => d.qcStatus === 'EXEMPT').length,
    pendingDaysCount: productionDayQcRows.filter((d) => d.qcStatus === 'PENDING').length,
    approvedDaysCount: productionDayQcRows.filter((d) => d.qcStatus === 'APPROVED').length,
    rejectedDaysCount: productionDayQcRows.filter((d) => d.qcStatus === 'REJECTED').length,
    totalOutputsCount: (outputRowsRaw || []).length,
    finishedLotsCount: (finishedLotsRaw || []).length,
    goodQtyTotal: round2(productionBatchQcSummary.reduce((s, b) => s + b.goodQty, 0)),
    rejectedQtyTotal: round2(productionBatchQcSummary.reduce((s, b) => s + b.rejectedQty, 0)),
    quarantineQty: round2(productionBatchQcSummary.reduce((s, b) => s + b.quarantineQty, 0)),
    withoutTax: round2(productionBatchQcSummary.reduce((s, b) => s + b.withoutTax, 0)),
    gstTax: round2(productionBatchQcSummary.reduce((s, b) => s + b.gstTax, 0)),
    withTax: round2(productionBatchQcSummary.reduce((s, b) => s + b.withTax, 0)),
  };

  // ── 6. 9 Analytics Chart Datasets ──
  const grnLabPipelineChart = [
    {
      name: 'Lab Exempt (Auto)',
      count: scopedGrns.filter((g) => g.isExempt).length,
      withoutTax: round2(scopedGrns.filter((g) => g.isExempt).reduce((s, g) => s + g.withoutTax, 0)),
      gstTax: round2(scopedGrns.filter((g) => g.isExempt).reduce((s, g) => s + g.gstTax, 0)),
      withTax: round2(scopedGrns.filter((g) => g.isExempt).reduce((s, g) => s + g.withTax, 0)),
    },
    {
      name: 'Lab Tested Approved',
      count: scopedGrns.filter((g) => !g.isExempt && g.status === 'LAB_APPROVED').length,
      withoutTax: round2(scopedGrns.filter((g) => !g.isExempt && g.status === 'LAB_APPROVED').reduce((s, g) => s + g.withoutTax, 0)),
      gstTax: round2(scopedGrns.filter((g) => !g.isExempt && g.status === 'LAB_APPROVED').reduce((s, g) => s + g.gstTax, 0)),
      withTax: round2(scopedGrns.filter((g) => !g.isExempt && g.status === 'LAB_APPROVED').reduce((s, g) => s + g.withTax, 0)),
    },
    {
      name: 'Pending Lab Review',
      count: pendingRmTests.length,
      withoutTax: round2(pendingRmTests.reduce((s, g) => s + g.withoutTax, 0)),
      gstTax: round2(pendingRmTests.reduce((s, g) => s + g.gstTax, 0)),
      withTax: round2(pendingRmTests.reduce((s, g) => s + g.withTax, 0)),
    },
    {
      name: 'Re-Sample Required',
      count: grnSummary.resampleGrns,
      withoutTax: round2(scopedGrns.filter((g) => g.status === 'LAB_RESAMPLE').reduce((s, g) => s + g.withoutTax, 0)),
      gstTax: round2(scopedGrns.filter((g) => g.status === 'LAB_RESAMPLE').reduce((s, g) => s + g.gstTax, 0)),
      withTax: round2(scopedGrns.filter((g) => g.status === 'LAB_RESAMPLE').reduce((s, g) => s + g.withTax, 0)),
    },
    {
      name: 'Lab Rejected',
      count: grnSummary.rejectedGrns,
      withoutTax: round2(scopedGrns.filter((g) => g.status === 'LAB_REJECTED').reduce((s, g) => s + g.withoutTax, 0)),
      gstTax: round2(scopedGrns.filter((g) => g.status === 'LAB_REJECTED').reduce((s, g) => s + g.gstTax, 0)),
      withTax: round2(scopedGrns.filter((g) => g.status === 'LAB_REJECTED').reduce((s, g) => s + g.withTax, 0)),
    },
  ].filter((d) => d.count > 0 || d.name === 'Pending Lab Review' || d.name === 'Lab Tested Approved');

  const monthMap = new Map();
  for (const g of scopedGrns) {
    const mk = getMonthKey(g.receivedDate || g.createdAt);
    const prev = monthMap.get(mk) || { name: mk, withoutTax: 0, gstTax: 0, withTax: 0, count: 0 };
    prev.withoutTax = round2(prev.withoutTax + g.withoutTax);
    prev.gstTax = round2(prev.gstTax + g.gstTax);
    prev.withTax = round2(prev.withTax + g.withTax);
    prev.count += 1;
    monthMap.set(mk, prev);
  }
  const grnTaxMonthlyTrendChart = Array.from(monthMap.values()).sort((a, b) => a.name.localeCompare(b.name));

  const supplierMap = new Map();
  for (const g of scopedGrns) {
    const key = g.supplierName || 'Local Purchase';
    const prev = supplierMap.get(key) || {
      name: key.length > 22 ? `${key.slice(0, 20)}...` : key,
      fullName: key,
      grns: 0,
      exempt: 0,
      tested: 0,
      withoutTax: 0,
      gstTax: 0,
      withTax: 0,
    };
    prev.grns += 1;
    if (g.isExempt) prev.exempt += 1;
    else prev.tested += 1;
    prev.withoutTax = round2(prev.withoutTax + g.withoutTax);
    prev.gstTax = round2(prev.gstTax + g.gstTax);
    prev.withTax = round2(prev.withTax + g.withTax);
    supplierMap.set(key, prev);
  }
  const grnBySupplierChart = Array.from(supplierMap.values())
    .sort((a, b) => b.withTax - a.withTax)
    .slice(0, 12);

  const rmLabDecisionsChart = [
    { name: 'RM Lab Passed (Direct)', count: rmLabResultItems.filter((r) => r.needTesting && r.passed).length },
    { name: 'RM Lab Failed', count: rmLabResultItems.filter((r) => !r.passed).length },
    { name: 'Exempt Line Passed', count: rmLabResultItems.filter((r) => !r.needTesting && r.passed).length },
    { name: 'Pending Queue GRNs', count: pendingRmTests.length },
  ].filter((d) => d.count > 0 || d.name === 'Pending Queue GRNs');

  const labCategoryCoverageChart = rmLabCategories
    .map((c) => ({
      name: c.name,
      parametersCount: c.parameterCount,
      requiredRulesCount: c.requiredRulesCount,
      testsApplied: c.grnTestsCount,
    }))
    .sort((a, b) => b.parametersCount - a.parametersCount);

  const labInvCatMap = new Map();
  for (const item of labInventoryItems) {
    const key = item.itemCategory || 'CONSUMABLE';
    const prev = labInvCatMap.get(key) || { name: key, itemsCount: 0, totalStock: 0, alertsCount: 0 };
    prev.itemsCount += 1;
    prev.totalStock = round2(prev.totalStock + item.currentStock);
    if (['LOW_STOCK', 'CRITICAL', 'EXPIRED'].includes(item.status)) prev.alertsCount += 1;
    labInvCatMap.set(key, prev);
  }
  const labInventoryByCategoryChart = Array.from(labInvCatMap.values());

  const usageItemMap = new Map();
  for (const u of labInventoryUsages) {
    const key = u.itemName || 'Item';
    const prev = usageItemMap.get(key) || { name: key, quantityUsed: 0, events: 0 };
    prev.quantityUsed = round2(prev.quantityUsed + u.quantityUsed);
    prev.events += 1;
    usageItemMap.set(key, prev);
  }
  const labInventoryUsageTrendChart = Array.from(usageItemMap.values())
    .sort((a, b) => b.quantityUsed - a.quantityUsed)
    .slice(0, 12);

  const qcDispositionStatuses = ['EXEMPT', 'APPROVED', 'PENDING', 'REJECTED'];
  const productionQcStatusChart = qcDispositionStatuses
    .map((st) => ({
      name: st,
      batches: productionBatchQcSummary.filter((b) => b.qcStatus === st).length,
      days: productionDayQcRows.filter((d) => d.qcStatus === st).length,
    }))
    .filter((r) => r.batches > 0 || r.days > 0 || r.name === 'PENDING');

  const productionYieldVsRejectionChart = productionBatchQcSummary
    .slice(0, 12)
    .map((b) => ({
      name: b.referenceNo,
      goodQty: b.goodQty,
      rejectedQty: b.rejectedQty,
      withTax: b.withTax,
      withoutTax: b.withoutTax,
    }));

  return {
    fetchedAt,
    generatedAt: new Date().toISOString(),
    filterInfo: {
      preset: dateRange.preset,
      label: dateRange.label,
      startDate: dateRange.startDate.toISOString(),
      endDate: dateRange.endDate.toISOString(),
    },
    summary: {
      grns: grnSummary,
      rmLab: rmLabSummary,
      categories: categorySummary,
      labInventory: labInventorySummary,
      productionQc: productionQcSummary,
      overallHealth: {
        totalInspectionPoints:
          grnSummary.totalGrns +
          rmLabSummary.completedTestsCount +
          productionQcSummary.totalBatchesCount +
          productionQcSummary.totalDaysCount,
        combinedCompliancePct: round2(
          ((grnSummary.approvedGrns + productionQcSummary.approvedBatchesCount + productionQcSummary.exemptBatchesCount) /
            Math.max(1, grnSummary.totalGrns + productionQcSummary.totalBatchesCount)) *
            100
        ),
        quarantineExposureQty: productionQcSummary.quarantineQty,
      },
    },
    grns: scopedGrns.map(({ _rawItems, _rawLabTest, _po, ...rest }) => rest),
    pendingRmTests,
    rmLabResults,
    rmLabResultItems,
    legacyRmTests: scopedLegacyRmTests,
    rmLabCategories,
    labInventoryItems,
    labInventoryUsages,
    productionQcQueue,
    productionQcEvaluations,
    productionBatchQcSummary,
    productionDayQcRows,
    charts: {
      grnLabPipeline: grnLabPipelineChart,
      grnTaxMonthlyTrend: grnTaxMonthlyTrendChart,
      grnBySupplier: grnBySupplierChart,
      rmLabDecisions: rmLabDecisionsChart,
      labCategoryCoverage: labCategoryCoverageChart,
      labInventoryByCategory: labInventoryByCategoryChart,
      labInventoryUsageTrend: labInventoryUsageTrendChart,
      productionQcStatus: productionQcStatusChart,
      productionYieldVsRejection: productionYieldVsRejectionChart,
    },
  };
}

module.exports = {
  buildLabReports,
  computeLabInventoryStatus,
  normalizeQcStatus,
};
