const { resolveDateRange } = require('../../../utils/dateRangePresets');

const toNum = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const roundN = (v, decimals = 2) => {
  const f = 10 ** decimals;
  return Math.round((toNum(v) + Number.EPSILON) * f) / f;
};

const round2 = (v) => roundN(v, 2);
const round4 = (v) => roundN(v, 4);

function toIsoDate(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function normalizeVendorKey(name) {
  return String(name || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

function normalizeGstin(gstin) {
  const clean = String(gstin || '').trim().toUpperCase();
  if (!clean || clean === 'URP' || clean === 'N/A' || clean === 'NA' || clean.length < 10) return '';
  return clean;
}

/**
 * Computes consistent Excl Tax, GST Tax, Charges, RoundOff, Grand Total, Paid & Due
 * for a single RawMaterialPO row matching `/purchase-orders` & `/reports/overall`.
 */
function parseRmPoFinancials(po) {
  const itemsArr = Array.isArray(po.items) ? po.items : [];
  const itemSubtotalSum = itemsArr.reduce(
    (s, it) => s + toNum(it.subtotal || toNum(it.quantity) * toNum(it.unitPrice)),
    0
  );
  const itemTaxSum = itemsArr.reduce((s, it) => {
    const sub = toNum(it.subtotal || toNum(it.quantity) * toNum(it.unitPrice));
    const pct = toNum(it.gstPercentage ?? it.gstPercent ?? 0);
    const explicitTax = toNum(it.taxAmount || it.gstAmount || 0);
    return s + (explicitTax > 0 ? explicitTax : (it.gstApplicable !== false && pct > 0 ? (sub * pct) / 100 : 0));
  }, 0);

  const subtotal = round2(toNum(po.subtotal) > 0 ? toNum(po.subtotal) : itemSubtotalSum);
  const cgst = round2(po.cgst);
  const sgst = round2(po.sgst);
  const igst = round2(po.igst);
  const headerGst = round2(toNum(po.orderTax) > 0 ? toNum(po.orderTax) : cgst + sgst + igst);
  const otherCharges = round2(toNum(po.otherCharges) + toNum(po.shipping) - toNum(po.discount));
  const grandTotal = round2(toNum(po.grandTotal) > 0 ? toNum(po.grandTotal) : toNum(po.amount));
  const tax = round2(
    headerGst > 0
      ? headerGst
      : itemTaxSum > 0
        ? itemTaxSum
        : subtotal > 0 && grandTotal >= subtotal + otherCharges
          ? grandTotal - subtotal - otherCharges
          : 0
  );
  const exclTax = subtotal > 0 ? subtotal : round2(Math.max(0, grandTotal - tax - otherCharges));
  const explicitRoundOff = toNum(po.roundOff, NaN);
  const roundOff = Number.isFinite(explicitRoundOff)
    ? round2(explicitRoundOff)
    : round2(grandTotal - (exclTax + tax + otherCharges));

  const paidAmount = round2(po.paidAmount);
  const cappedPaid = round2(Math.min(paidAmount, grandTotal));
  const overpaid = round2(Math.max(0, paidAmount - grandTotal));
  const dueAmount = round2(Math.max(0, grandTotal - paidAmount));
  const isDeleted = Boolean(po.deletedAt) || String(po.status || '').toUpperCase() === 'DELETED';
  const poStatus = String(po.status || (isDeleted ? 'DELETED' : 'DRAFT')).toUpperCase();
  const paymentStatus = String(
    po.paymentStatus || (dueAmount <= 0.01 && grandTotal > 0 ? 'PAID' : paidAmount > 0 ? 'PARTIALLY_PAID' : 'UNPAID')
  ).toUpperCase();

  return {
    exclTax,
    cgst,
    sgst,
    igst,
    tax,
    otherCharges,
    roundOff,
    withTax: grandTotal,
    paidAmount,
    cappedPaid,
    overpaid,
    dueAmount,
    isDeleted,
    poStatus,
    paymentStatus,
    itemNames: itemsArr.length > 0 ? itemsArr.map((it) => it.name || po.name).filter(Boolean).join(', ') : (po.name || 'Raw Material'),
    itemCount: itemsArr.length || 1,
  };
}

/**
 * Parses Without Tax, GST Tax, Extra Charges, RoundOff, With Tax, Paid & Due for an Expense record.
 */
function parseExpenseFinancials(exp) {
  const cgst = round2(exp.cgstAmount);
  const sgst = round2(exp.sgstAmount);
  const igst = round2(exp.igstAmount);
  const gstAmt = round2(cgst + sgst + igst);
  const charges = round2(
    toNum(exp.shippingAmount) +
      toNum(exp.packingAmount) +
      toNum(exp.loadingAmount) +
      toNum(exp.otherCharges) -
      toNum(exp.discountAmount)
  );
  const withTax = round2(toNum(exp.totalAmount) > 0 ? toNum(exp.totalAmount) : toNum(exp.amount));
  const roundOff = round2(exp.roundOff);
  const rawTaxable = round2(exp.taxableAmount);
  const exclTax = rawTaxable > 0 ? round2(rawTaxable + charges) : round2(Math.max(0, withTax - gstAmt - roundOff));
  const rawPaid = round2(exp.paidAmount);
  const paidAmount =
    rawPaid > 0
      ? round2(Math.min(withTax, rawPaid))
      : String(exp.paymentStatus || '').toUpperCase() === 'PAID'
        ? withTax
        : 0;
  const dueAmount = round2(Math.max(0, withTax - paidAmount));
  const paymentStatus = String(
    exp.paymentStatus || (dueAmount <= 0.01 && withTax > 0 ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID')
  ).toUpperCase();

  return {
    exclTax,
    cgst,
    sgst,
    igst,
    gstAmt,
    charges,
    roundOff,
    withTax,
    paidAmount,
    dueAmount,
    paymentStatus,
  };
}

/**
 * Builds the comprehensive `/reports/purchase-vendor` Supplier / Vendor Reports payload unifying:
 * 1. `/parties/suppliers` Master Supplier Directory
 * 2. `/purchase-orders` Raw Material Direct POs, GRNs & Purchase Returns
 * 3. `/asset-management/` Asset POs, Asset GRPOs, Asset AP Invoices & Fixed Assets
 * 4. `/finance/expenses` Vendor Expenses vs All Expenses Breakdown
 * 5. Raw Material Lots, RM Stock Adjustments, RM Wastage & Product Stock Adjustments traced to Vendors
 */
async function buildSupplierVendorReport(
  prisma,
  {
    fetchedAt = new Date().toISOString(),
    datePreset = 'all',
    startDate = null,
    endDate = null,
    rmInOutPayload = null,
  } = {}
) {
  const safeQuery = (label, promise, fallback = []) =>
    promise.catch((err) => {
      console.warn(`[supplierVendorReport] ${label} failed:`, err?.message || err);
      return fallback;
    });

  const normalizedPreset = String(datePreset || 'all').trim().toLowerCase() || 'all';
  const dateRange = resolveDateRange(normalizedPreset, startDate, endDate);
  const isAllTime = dateRange.preset === 'all';
  const inDateScope = (dt) => {
    if (isAllTime) return true;
    const d = new Date(dt);
    if (Number.isNaN(d.getTime())) return false;
    return d >= dateRange.startDate && d <= dateRange.endDate;
  };

  const [
    rmInOutRes,
    suppliersRaw,
    rmPOsRaw,
    poAuditDeletedRaw,
    assetPOsRaw,
    assetGRPOsRaw,
    assetInvoicesRaw,
    assetsRaw,
    expensesRaw,
    rmAdjustmentsRaw,
    prodAdjustmentsRaw,
    rmWasteItemsRaw,
    prodWastageRaw,
    purchaseReturnsRaw,
    invBatchesRaw,
    rmQuotsRaw,
  ] = await Promise.all([
    rmInOutPayload
      ? Promise.resolve(rmInOutPayload)
      : (() => {
          const { computeRmStockCore } = require('../../rawmaterial/rawmaterial.controller');
          return safeQuery('computeRmStockCore', computeRmStockCore({ period: 'all' }), { materials: [] });
        })(),
    prisma.supplier?.findMany
      ? safeQuery(
          'suppliers',
          prisma.supplier.findMany({
            select: {
              id: true,
              name: true,
              contactPerson: true,
              email: true,
              phone: true,
              address: true,
              gstin: true,
              pan: true,
              openingBalance: true,
              balanceType: true,
              creditLimit: true,
              status: true,
              createdAt: true,
            },
            orderBy: { name: 'asc' },
          })
        )
      : Promise.resolve([]),
    prisma.rawMaterialPO?.findMany
      ? safeQuery(
          'rmPOs',
          prisma.rawMaterialPO.findMany({
            include: {
              supplier: { select: { id: true, name: true, gstin: true, phone: true } },
              uom: { select: { abbreviation: true, name: true } },
              grnReceives: { select: { id: true, referenceNo: true, receivedDate: true } },
              purchaseReturns: { select: { id: true, referenceNo: true, returnQty: true } },
            },
            orderBy: { createdAt: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.auditLog?.findMany
      ? safeQuery(
          'poAuditDeleted',
          prisma.auditLog.findMany({
            where: {
              OR: [
                { action: { contains: 'PO_DELETE', mode: 'insensitive' } },
                { tableName: 'RawMaterialPO', action: { contains: 'DELETE', mode: 'insensitive' } },
              ],
            },
            orderBy: { createdAt: 'desc' },
            take: 100,
          })
        )
      : Promise.resolve([]),
    prisma.assetPO?.findMany
      ? safeQuery(
          'assetPOs',
          prisma.assetPO.findMany({
            include: { items: true },
            orderBy: { poDate: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.assetGRPO?.findMany
      ? safeQuery(
          'assetGRPOs',
          prisma.assetGRPO.findMany({
            include: { items: true },
            orderBy: { grpoDate: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.assetAPInvoice?.findMany
      ? safeQuery(
          'assetAPInvoices',
          prisma.assetAPInvoice.findMany({
            include: { items: true },
            orderBy: { vendorInvoiceDate: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.asset?.findMany
      ? safeQuery(
          'assets',
          prisma.asset.findMany({
            orderBy: { purchaseDate: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.expense?.findMany
      ? safeQuery(
          'expenses',
          prisma.expense.findMany({
            include: {
              expenseCategory: { select: { id: true, name: true, code: true } },
            },
            orderBy: { date: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.rMStockAdjustment?.findMany
      ? safeQuery(
          'rmAdjustments',
          prisma.rMStockAdjustment.findMany({
            include: {
              rawMaterial: { select: { id: true, code: true, name: true, unitId: true, ratePerUnit: true } },
              user: { select: { id: true, name: true } },
            },
            orderBy: { createdAt: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.productStockAdjustment?.findMany
      ? safeQuery(
          'prodAdjustments',
          prisma.productStockAdjustment.findMany({
            include: {
              product: { select: { id: true, code: true, name: true, salePrice: true, totalCost: true } },
              user: { select: { id: true, name: true } },
            },
            orderBy: { createdAt: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.rMWasteItem?.findMany
      ? safeQuery(
          'rmWasteItems',
          prisma.rMWasteItem.findMany({
            include: {
              waste: { select: { id: true, referenceNo: true, date: true, note: true, totalLoss: true } },
              rawMaterial: { select: { id: true, code: true, name: true, unitId: true, ratePerUnit: true } },
            },
            orderBy: { createdAt: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.productWastage?.findMany
      ? safeQuery(
          'prodWastage',
          prisma.productWastage.findMany({
            include: {
              product: { select: { id: true, code: true, name: true, salePrice: true, totalCost: true } },
              creator: { select: { id: true, name: true } },
            },
            orderBy: { date: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.purchaseReturn?.findMany
      ? safeQuery(
          'purchaseReturns',
          prisma.purchaseReturn.findMany({
            include: {
              po: {
                select: {
                  id: true,
                  referenceNo: true,
                  supplierId: true,
                  quantity: true,
                  subtotal: true,
                  grandTotal: true,
                  supplier: { select: { id: true, name: true } },
                },
              },
              grn: { select: { id: true, referenceNo: true, receivedDate: true } },
              creator: { select: { id: true, name: true } },
            },
            orderBy: { returnDate: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.inventoryBatch?.findMany
      ? safeQuery(
          'invBatches',
          prisma.inventoryBatch.findMany({
            include: {
              po: { select: { id: true, referenceNo: true, supplierId: true, supplier: { select: { id: true, name: true } } } },
              grn: { select: { id: true, referenceNo: true } },
              uom: { select: { abbreviation: true, name: true } },
            },
            orderBy: { createdAt: 'desc' },
          })
        )
      : Promise.resolve([]),
    prisma.rMQuotation?.findMany
      ? safeQuery(
          'rmQuotations',
          prisma.rMQuotation.findMany({
            include: {
              suppliers: {
                include: {
                  supplier: { select: { id: true, name: true } },
                  responses: { select: { id: true, grandTotal: true, submittedAt: true } },
                },
              },
            },
            orderBy: { quotationDate: 'desc' },
          })
        )
      : Promise.resolve([]),
  ]);

  // ── 1. Indexes for Suppliers, RM Valuation & Batch -> Vendor Traceability ──
  const rmById = new Map();
  for (const m of rmInOutRes?.materials || []) {
    rmById.set(m.id, m);
  }

  const vendorMap = new Map(); // canonical vendorKey -> unified vendor ledger record
  const vendorById = new Map(); // supplier.id -> canonical vendorKey
  const vendorByNameNorm = new Map(); // normalized uppercase name -> canonical vendorKey
  const vendorByGstin = new Map(); // normalized gstin -> canonical vendorKey
  const vendorByAssetCode = new Map(); // Asset vendorCode -> canonical vendorKey

  const createEmptyVendor = (opts = {}) => ({
    key: opts.key,
    supplierId: opts.supplierId || null,
    vendorCode: opts.vendorCode || null,
    name: opts.name || 'Unnamed Vendor',
    contactPerson: opts.contactPerson || '—',
    phone: opts.phone || '—',
    email: opts.email || '—',
    gstin: opts.gstin || '—',
    pan: opts.pan || '—',
    address: opts.address || '—',
    status: opts.status || 'ACTIVE',
    isRegisteredSupplier: Boolean(opts.isRegisteredSupplier),
    openingBalance: round2(opts.openingBalance),
    balanceType: opts.balanceType || 'CREDIT',
    creditLimit: round2(opts.creditLimit),
    streams: new Set(),

    // Raw Materials Procurement (/purchase-orders)
    rmPoCount: 0,
    rmPoExclTax: 0,
    rmPoTaxAmt: 0,
    rmPoOtherAndRound: 0,
    rmPoWithTax: 0,
    rmPoPaid: 0,
    rmPoDue: 0,
    rmPoGrnCount: 0,
    rmQuotationInvites: 0,
    rmQuotationResponses: 0,

    // Asset Management (/asset-management/)
    assetPoCount: 0,
    assetPoExclTax: 0,
    assetPoTaxAmt: 0,
    assetPoWithTax: 0,
    assetInvoiceCount: 0,
    assetInvoiceWithTax: 0,
    assetInvoicePaid: 0,
    assetInvoiceDue: 0,
    assetGrpoCount: 0,
    assetsCount: 0,
    assetsCapitalizedCost: 0,

    // Finance Expenses (/finance/expenses)
    expenseCount: 0,
    expenseExclTax: 0,
    expenseTaxAmt: 0,
    expenseWithTax: 0,
    expensePaid: 0,
    expenseDue: 0,

    // Inventory Lots, Adjustments, Wastage & Returns Traced to Supplier
    rmLotsCount: 0,
    rmLotsActiveQty: 0,
    rmLotsExpiredQty: 0,
    rmLotsStockWithTax: 0,
    rmLotsExpiredWithTax: 0,
    rmAdjCount: 0,
    rmAdjNetQty: 0,
    rmAdjWithTax: 0,
    rmWasteCount: 0,
    rmWasteWithTax: 0,
    purchaseReturnCount: 0,
    purchaseReturnQty: 0,
    purchaseReturnValue: 0,

    // Combined Rollups
    combinedDocsCount: 0,
    combinedExclTax: 0,
    combinedTaxAmt: 0,
    combinedWithTax: 0,
    combinedPaid: 0,
    combinedDue: 0,
    sharePct: 0,
  });

  // Register `/parties/suppliers` Master Records first
  for (const sup of suppliersRaw || []) {
    const normName = normalizeVendorKey(sup.name);
    const normGst = normalizeGstin(sup.gstin);
    const key = sup.id;
    const rec = createEmptyVendor({
      key,
      supplierId: sup.id,
      name: sup.name,
      contactPerson: sup.contactPerson || '—',
      phone: sup.phone || '—',
      email: sup.email || '—',
      gstin: sup.gstin || '—',
      pan: sup.pan || '—',
      address: sup.address || '—',
      status: sup.status || 'ACTIVE',
      isRegisteredSupplier: true,
      openingBalance: sup.openingBalance,
      balanceType: sup.balanceType || 'CREDIT',
      creditLimit: sup.creditLimit,
    });
    vendorMap.set(key, rec);
    vendorById.set(sup.id, key);
    if (normName && !vendorByNameNorm.has(normName)) vendorByNameNorm.set(normName, key);
    if (normGst && !vendorByGstin.has(normGst)) vendorByGstin.set(normGst, key);
  }

  const ensureVendor = ({ supplierId, name, gstin, vendorCode, streamLabel, pan, phone, address }) => {
    let resolvedKey = null;
    if (supplierId && vendorById.has(supplierId)) {
      resolvedKey = vendorById.get(supplierId);
    }
    const normGst = normalizeGstin(gstin);
    if (!resolvedKey && normGst && vendorByGstin.has(normGst)) {
      resolvedKey = vendorByGstin.get(normGst);
    }
    const normName = normalizeVendorKey(name);
    if (!resolvedKey && normName && vendorByNameNorm.has(normName)) {
      resolvedKey = vendorByNameNorm.get(normName);
    }
    if (!resolvedKey && vendorCode && vendorByAssetCode.has(vendorCode)) {
      resolvedKey = vendorByAssetCode.get(vendorCode);
    }

    if (!resolvedKey) {
      const displayName = String(name || '').trim() || (vendorCode ? `Vendor ${vendorCode}` : 'Unassigned Vendor');
      const fallbackKey = supplierId || (normName ? `V::${normName}` : `V::${vendorCode || 'UNKNOWN'}`);
      if (!vendorMap.has(fallbackKey)) {
        vendorMap.set(
          fallbackKey,
          createEmptyVendor({
            key: fallbackKey,
            supplierId: supplierId || null,
            vendorCode: vendorCode || null,
            name: displayName,
            gstin: gstin || '—',
            pan: pan || '—',
            phone: phone || '—',
            address: address || '—',
            status: 'ACTIVE',
            isRegisteredSupplier: false,
          })
        );
      }
      resolvedKey = fallbackKey;
      if (supplierId) vendorById.set(supplierId, resolvedKey);
      if (normName && !vendorByNameNorm.has(normName)) vendorByNameNorm.set(normName, resolvedKey);
      if (normGst && !vendorByGstin.has(normGst)) vendorByGstin.set(normGst, resolvedKey);
    }

    const v = vendorMap.get(resolvedKey);
    if (vendorCode && !v.vendorCode) {
      v.vendorCode = vendorCode;
      vendorByAssetCode.set(vendorCode, resolvedKey);
    } else if (vendorCode && !vendorByAssetCode.has(vendorCode)) {
      vendorByAssetCode.set(vendorCode, resolvedKey);
    }
    if (streamLabel) v.streams.add(streamLabel);
    return v;
  };

  // Map rawMaterialId -> fallback Supplier from InventoryBatches & POs
  const batchById = new Map();
  const batchByNumber = new Map();
  const defaultVendorByRmId = new Map(); // rawMaterialId -> { supplierId, supplierName, poRef }
  for (const ib of invBatchesRaw || []) {
    batchById.set(ib.id, ib);
    if (ib.batchNumber) batchByNumber.set(ib.batchNumber, ib);
    const sid = ib.supplierId || ib.po?.supplierId || null;
    const sName = ib.po?.supplier?.name || (sid && vendorById.has(sid) ? vendorMap.get(vendorById.get(sid))?.name : null);
    if (ib.rawMaterialId && (sid || sName) && !defaultVendorByRmId.has(ib.rawMaterialId)) {
      defaultVendorByRmId.set(ib.rawMaterialId, {
        supplierId: sid,
        supplierName: sName || 'Unknown Vendor',
        poRef: ib.po?.referenceNo || '—',
        batchNumber: ib.batchNumber,
      });
    }
  }

  // Timeline bucket helper (YYYY-MM)
  const monthlyTimelineMap = new Map();
  const addMonthlyTrend = (dateInput, bucketKey, amount) => {
    const d = new Date(dateInput);
    if (Number.isNaN(d.getTime())) return;
    const ym = d.toISOString().slice(0, 7);
    const cur = monthlyTimelineMap.get(ym) || {
      name: ym,
      rmPoWithTax: 0,
      assetWithTax: 0,
      expenseWithTax: 0,
      totalWithTax: 0,
    };
    cur[bucketKey] = round2(cur[bucketKey] + toNum(amount));
    cur.totalWithTax = round2(cur.rmPoWithTax + cur.assetWithTax + cur.expenseWithTax);
    monthlyTimelineMap.set(ym, cur);
  };

  // ── 2. Raw Material Direct Purchase Orders (/purchase-orders) ──────────────
  const rmPoRows = [];
  const seenPoIds = new Set();
  for (const po of rmPOsRaw || []) {
    seenPoIds.add(po.id);
    if (!inDateScope(po.createdAt)) continue;
    const f = parseRmPoFinancials(po);
    const v = ensureVendor({
      supplierId: po.supplierId,
      name: po.supplier?.name || 'Local / Unassigned Vendor',
      gstin: po.supplier?.gstin,
      phone: po.supplier?.phone,
      streamLabel: 'RM_PO',
    });

    if (!f.isDeleted) {
      v.rmPoCount += 1;
      v.rmPoExclTax = round2(v.rmPoExclTax + f.exclTax);
      v.rmPoTaxAmt = round2(v.rmPoTaxAmt + f.tax);
      v.rmPoOtherAndRound = round2(v.rmPoOtherAndRound + f.otherCharges + f.roundOff);
      v.rmPoWithTax = round2(v.rmPoWithTax + f.withTax);
      v.rmPoPaid = round2(v.rmPoPaid + f.cappedPaid);
      v.rmPoDue = round2(v.rmPoDue + f.dueAmount);
      v.rmPoGrnCount += Array.isArray(po.grnReceives) ? po.grnReceives.length : 0;
      addMonthlyTrend(po.createdAt, 'rmPoWithTax', f.withTax);
    }

    rmPoRows.push({
      id: po.id,
      referenceNo: po.referenceNo || 'PO',
      date: toIsoDate(po.createdAt),
      supplierId: v.supplierId,
      vendorKey: v.key,
      supplierName: v.name,
      supplierGstin: v.gstin,
      rmName: f.itemNames,
      itemCount: f.itemCount,
      quantity: round4(po.quantity),
      uom: po.uom?.abbreviation || po.uom?.name || 'unit',
      exclTax: f.exclTax,
      taxAmt: f.tax,
      otherAndRound: round2(f.otherCharges + f.roundOff),
      withTax: f.withTax,
      paidAmount: f.cappedPaid,
      rawPaidAmount: f.paidAmount,
      dueAmount: f.dueAmount,
      poStatus: f.poStatus,
      paymentStatus: f.paymentStatus,
      deliveredStatus: String(po.deliveredStatus || 'PENDING').toUpperCase(),
      grnCount: Array.isArray(po.grnReceives) ? po.grnReceives.length : 0,
      isDeleted: f.isDeleted,
    });
  }

  // Fallback for any hard-deleted POs recorded only in AuditLog
  for (const log of poAuditDeletedRaw || []) {
    if (!log.recordId || seenPoIds.has(log.recordId)) continue;
    const prev = log.oldValue && typeof log.oldValue === 'object' ? log.oldValue : {};
    if (!inDateScope(prev.createdAt || log.createdAt)) continue;
    const withTax = round2(prev.grandTotal ?? prev.amount ?? 0);
    const exclTax = round2(prev.subtotal ?? withTax);
    const taxAmt = round2(toNum(prev.orderTax) || toNum(prev.cgst) + toNum(prev.sgst) + toNum(prev.igst));
    rmPoRows.push({
      id: log.recordId,
      referenceNo: prev.referenceNo || `DEL-${String(log.recordId).slice(0, 8)}`,
      date: toIsoDate(prev.createdAt || log.createdAt),
      supplierId: prev.supplierId || null,
      vendorKey: prev.supplierId || 'DELETED_PO',
      supplierName: prev.supplierName || 'Deleted PO Vendor',
      supplierGstin: '—',
      rmName: prev.name || 'Deleted PO',
      itemCount: 1,
      quantity: round4(prev.quantity),
      uom: 'unit',
      exclTax,
      taxAmt,
      otherAndRound: 0,
      withTax,
      paidAmount: round2(prev.paidAmount),
      rawPaidAmount: round2(prev.paidAmount),
      dueAmount: round2(Math.max(0, withTax - toNum(prev.paidAmount))),
      poStatus: 'DELETED',
      paymentStatus: String(prev.paymentStatus || 'UNPAID').toUpperCase(),
      deliveredStatus: 'DELETED',
      grnCount: 0,
      isDeleted: true,
    });
  }

  // Track RM Quotation requests & responses per supplier
  for (const rq of rmQuotsRaw || []) {
    if (!inDateScope(rq.quotationDate || rq.createdAt)) continue;
    for (const rqs of rq.suppliers || []) {
      const v = ensureVendor({
        supplierId: rqs.supplierId,
        name: rqs.supplier?.name || rqs.supplierEmail || 'Quoted Supplier',
        streamLabel: 'RM_QUOT',
      });
      v.rmQuotationInvites += 1;
      v.rmQuotationResponses += Array.isArray(rqs.responses) ? rqs.responses.length : 0;
    }
  }

  // ── 3. Asset Management Vendors (/asset-management/) ───────────────────────
  const assetPoRows = [];
  for (const apo of assetPOsRaw || []) {
    if (!inDateScope(apo.poDate || apo.createdAt)) continue;
    const exclTax = round2(apo.subtotal);
    const taxAmt = round2(toNum(apo.taxAmount) > 0 ? toNum(apo.taxAmount) : toNum(apo.cgst) + toNum(apo.sgst) + toNum(apo.igst));
    const charges = round2(
      toNum(apo.shippingCharges) +
        toNum(apo.otherCharges) +
        toNum(apo.freight) +
        toNum(apo.loadingCharges) +
        toNum(apo.unloadingCharges) +
        toNum(apo.packingCharges) +
        toNum(apo.insurance) -
        toNum(apo.discount)
    );
    const withTax = round2(apo.grandTotal);
    const isCancelled = String(apo.status || '').toUpperCase() === 'CANCELLED';

    const v = ensureVendor({
      name: apo.vendorName,
      gstin: apo.vendorGstin,
      pan: apo.vendorPan,
      address: apo.address,
      vendorCode: apo.vendorCode,
      streamLabel: 'ASSET',
    });

    if (!isCancelled) {
      v.assetPoCount += 1;
      v.assetPoExclTax = round2(v.assetPoExclTax + exclTax + charges);
      v.assetPoTaxAmt = round2(v.assetPoTaxAmt + taxAmt);
      v.assetPoWithTax = round2(v.assetPoWithTax + withTax);
      addMonthlyTrend(apo.poDate || apo.createdAt, 'assetWithTax', withTax);
    }

    assetPoRows.push({
      id: apo.id,
      poNo: apo.poNo,
      date: toIsoDate(apo.poDate || apo.createdAt),
      vendorCode: apo.vendorCode,
      vendorName: v.name,
      vendorGstin: apo.vendorGstin || v.gstin || '—',
      poType: apo.poType || 'Standard',
      purchaseType: apo.purchaseType || 'Asset Capitalization',
      costCenter: apo.costCenter || '—',
      itemsSummary: (apo.items || []).map((i) => i.description).filter(Boolean).join(', ') || 'Capital Asset',
      itemCount: (apo.items || []).length,
      exclTax: round2(exclTax + charges),
      taxAmt,
      roundOff: round2(apo.roundOff),
      withTax,
      status: apo.status || 'Draft',
      paymentTerms: apo.paymentTerms || '—',
    });
  }

  const assetInvoiceRows = [];
  for (const inv of assetInvoicesRaw || []) {
    if (!inDateScope(inv.vendorInvoiceDate || inv.createdAt)) continue;
    const exclTax = round2(inv.taxableAmount);
    const taxAmt = round2(inv.totalTax);
    const withTax = round2(inv.netPayable || inv.invoiceTotal);
    const isPaid = String(inv.status || '').toUpperCase() === 'PAID';
    const paid = isPaid ? withTax : 0;
    const due = round2(Math.max(0, withTax - paid));

    const v = ensureVendor({
      name: inv.vendorName,
      gstin: inv.vendorGstin,
      pan: inv.vendorPan,
      vendorCode: inv.vendorCode,
      streamLabel: 'ASSET',
    });

    v.assetInvoiceCount += 1;
    v.assetInvoiceWithTax = round2(v.assetInvoiceWithTax + withTax);
    v.assetInvoicePaid = round2(v.assetInvoicePaid + paid);
    v.assetInvoiceDue = round2(v.assetInvoiceDue + due);

    assetInvoiceRows.push({
      id: inv.id,
      invoiceNo: inv.invoiceNo,
      vendorInvoiceNo: inv.vendorInvoiceNo,
      poNo: inv.poNo,
      grpoNo: inv.grpoNo,
      date: toIsoDate(inv.vendorInvoiceDate || inv.createdAt),
      vendorCode: inv.vendorCode,
      vendorName: v.name,
      exclTax,
      taxAmt,
      withTax,
      paidAmount: paid,
      dueAmount: due,
      status: inv.status || 'Open',
    });
  }

  const assetGrpoRows = (assetGRPOsRaw || [])
    .filter((g) => inDateScope(g.grpoDate || g.createdAt))
    .map((g) => {
      const v = ensureVendor({ name: g.vendorName, vendorCode: g.vendorCode, streamLabel: 'ASSET' });
      v.assetGrpoCount += 1;
      return {
        id: g.id,
        grpoNo: g.grpoNo,
        poNo: g.poNo,
        vendorCode: g.vendorCode,
        vendorName: v.name,
        date: toIsoDate(g.grpoDate || g.createdAt),
        challanNo: g.challanNo || '—',
        qcStatus: g.qcStatus || '—',
        location: g.location || '—',
        itemCount: (g.items || []).length,
        acceptedQty: (g.items || []).reduce((s, it) => s + toNum(it.acceptedQty), 0),
        rejectedQty: (g.items || []).reduce((s, it) => s + toNum(it.rejectedQty), 0),
      };
    });

  const assetRegisterRows = (assetsRaw || [])
    .filter((a) => inDateScope(a.purchaseDate || a.createdAt))
    .map((a) => {
      const v = ensureVendor({ name: a.vendorName || 'Unassigned Asset Vendor', vendorCode: a.vendorCode, streamLabel: 'ASSET' });
      const capCost = round2(a.capitalizedCost || a.purchaseCost);
      v.assetsCount += 1;
      v.assetsCapitalizedCost = round2(v.assetsCapitalizedCost + capCost);
      return {
        id: a.id,
        assetId: a.assetId,
        assetName: a.assetName,
        category: a.category,
        vendorCode: a.vendorCode || v.vendorCode || '—',
        vendorName: v.name,
        poNo: a.poNo || '—',
        purchaseDate: toIsoDate(a.purchaseDate),
        purchaseCost: round2(a.purchaseCost),
        capitalizedCost: capCost,
        bookValue: round2(a.bookValue),
        department: a.department || '—',
        status: a.status || 'Active',
      };
    });

  // ── 4. Finance Expenses & Vendor Expenses (/finance/expenses) ──────────────
  const allExpenseRows = [];
  const vendorExpenseRows = [];
  const expenseCatMap = new Map();

  for (const exp of expensesRaw || []) {
    if (!inDateScope(exp.date || exp.createdAt)) continue;
    const f = parseExpenseFinancials(exp);
    const isVendor = Boolean(exp.isSupplierExpense || exp.supplierId || (exp.supplierName && String(exp.supplierName).trim()));
    const catName = exp.expenseCategory?.name || exp.category || 'Uncategorized';

    let vendorNameResolved = 'Internal / Direct';
    let vendorKey = null;
    if (isVendor) {
      const v = ensureVendor({
        supplierId: exp.supplierId,
        name: exp.supplierName || 'Vendor Expense',
        gstin: exp.supplierGstin,
        streamLabel: 'EXPENSE',
      });
      v.expenseCount += 1;
      v.expenseExclTax = round2(v.expenseExclTax + f.exclTax);
      v.expenseTaxAmt = round2(v.expenseTaxAmt + f.gstAmt);
      v.expenseWithTax = round2(v.expenseWithTax + f.withTax);
      v.expensePaid = round2(v.expensePaid + f.paidAmount);
      v.expenseDue = round2(v.expenseDue + f.dueAmount);
      vendorNameResolved = v.name;
      vendorKey = v.key;
      addMonthlyTrend(exp.date || exp.createdAt, 'expenseWithTax', f.withTax);
    }

    const catAgg = expenseCatMap.get(catName) || {
      category: catName,
      totalCount: 0,
      vendorCount: 0,
      internalCount: 0,
      exclTax: 0,
      gstAmt: 0,
      withTax: 0,
      vendorWithTax: 0,
      paidAmount: 0,
      dueAmount: 0,
    };
    catAgg.totalCount += 1;
    if (isVendor) {
      catAgg.vendorCount += 1;
      catAgg.vendorWithTax = round2(catAgg.vendorWithTax + f.withTax);
    } else {
      catAgg.internalCount += 1;
    }
    catAgg.exclTax = round2(catAgg.exclTax + f.exclTax);
    catAgg.gstAmt = round2(catAgg.gstAmt + f.gstAmt);
    catAgg.withTax = round2(catAgg.withTax + f.withTax);
    catAgg.paidAmount = round2(catAgg.paidAmount + f.paidAmount);
    catAgg.dueAmount = round2(catAgg.dueAmount + f.dueAmount);
    expenseCatMap.set(catName, catAgg);

    const row = {
      id: exp.id,
      expenseNumber: exp.expenseNumber || 'EXP',
      date: toIsoDate(exp.date || exp.createdAt),
      category: catName,
      title: exp.title,
      isVendorExpense: isVendor,
      vendorKey,
      supplierName: vendorNameResolved,
      supplierGstin: exp.supplierGstin || '—',
      invoiceNo: exp.invoiceNo || '—',
      exclTax: f.exclTax,
      gstAmt: f.gstAmt,
      charges: f.charges,
      roundOff: f.roundOff,
      withTax: f.withTax,
      paidAmount: f.paidAmount,
      dueAmount: f.dueAmount,
      paymentStatus: f.paymentStatus,
      paymentMode: exp.paymentMode || '—',
    };
    allExpenseRows.push(row);
    if (isVendor) vendorExpenseRows.push(row);
  }

  // ── 5. Inventory Lots, RM Adjustments, Wastage, Purchase Returns & Product Adj ──
  const nowMs = Date.now();
  const vendorRmLots = [];
  for (const ib of invBatchesRaw || []) {
    if (!inDateScope(ib.createdAt)) continue;
    const m = rmById.get(ib.rawMaterialId);
    const rateIncl = toNum(m?.rateWithTax ?? m?.ratePerUnit);
    const rateExcl = toNum(m?.rateWithoutTax ?? m?.masterStandardRate ?? rateIncl);
    const recQty = round4(ib.receivedQty);
    const remQty = round4(ib.netQty);
    const valExcl = round2(remQty * rateExcl);
    const valWith = round2(remQty * rateIncl);
    const valTax = round2(Math.max(0, valWith - valExcl));
    const isExpired = Boolean(ib.expiryDate && new Date(ib.expiryDate).getTime() < nowMs);
    const sid = ib.supplierId || ib.po?.supplierId || null;
    const sName = ib.po?.supplier?.name || (sid ? null : 'Unknown / Direct');
    const v = ensureVendor({ supplierId: sid, name: sName, streamLabel: 'RM_LOT' });

    v.rmLotsCount += 1;
    v.rmLotsActiveQty = round4(v.rmLotsActiveQty + remQty);
    v.rmLotsStockWithTax = round2(v.rmLotsStockWithTax + valWith);
    if (isExpired && remQty > 0) {
      v.rmLotsExpiredQty = round4(v.rmLotsExpiredQty + remQty);
      v.rmLotsExpiredWithTax = round2(v.rmLotsExpiredWithTax + valWith);
    }

    vendorRmLots.push({
      id: ib.id,
      batchNumber: ib.batchNumber,
      poRef: ib.po?.referenceNo || '—',
      grnRef: ib.grn?.referenceNo || '—',
      supplierName: v.name,
      rmCode: m?.code || 'RM',
      rmName: ib.rawMaterialName || m?.name || 'Raw Material',
      uom: ib.uom?.abbreviation || m?.uom || 'unit',
      receivedQty: recQty,
      remainingQty: remQty,
      exclTax: valExcl,
      taxAmt: valTax,
      withTax: valWith,
      expiryDate: toIsoDate(ib.expiryDate),
      isExpired,
      status: ib.status || 'AVAILABLE',
    });
  }

  const rmAdjustments = [];
  for (const adj of rmAdjustmentsRaw || []) {
    if (!inDateScope(adj.createdAt)) continue;
    const notesLower = String(adj.notes || '').toLowerCase();
    if (notesLower.includes('sold / dispatched in') || notesLower.includes('sold/dispatched in')) continue;

    const m = rmById.get(adj.rawMaterialId);
    const qty = Math.abs(round4(adj.quantity));
    const isAdd = String(adj.type || '').toUpperCase().includes('ADD');
    const sign = isAdd ? 1 : -1;
    const rateExcl = toNum(m?.rateWithoutTax ?? adj.rawMaterial?.ratePerUnit);
    const rateIncl = toNum(m?.rateWithTax ?? adj.rawMaterial?.ratePerUnit);
    const exclTax = round2(qty * rateExcl);
    const withTax = round2(qty * rateIncl);
    const taxAmt = round2(Math.max(0, withTax - exclTax));

    // Resolve Vendor via adj.batches JSON first, then fallback RM batch/PO lookup
    let tracedSid = null;
    let tracedName = 'Unlinked Vendor';
    let tracedPo = '—';
    const bArr = Array.isArray(adj.batches) ? adj.batches : [];
    for (const b of bArr) {
      const ib = (b.batchId && batchById.get(b.batchId)) || (b.batchNumber && batchByNumber.get(b.batchNumber));
      if (ib) {
        tracedSid = ib.supplierId || ib.po?.supplierId || null;
        tracedName = ib.po?.supplier?.name || tracedName;
        tracedPo = ib.po?.referenceNo || tracedPo;
        break;
      }
      if (b.supplierId || b.supplierName) {
        tracedSid = b.supplierId || null;
        tracedName = b.supplierName || tracedName;
        break;
      }
    }
    if (!tracedSid && tracedName === 'Unlinked Vendor' && defaultVendorByRmId.has(adj.rawMaterialId)) {
      const fb = defaultVendorByRmId.get(adj.rawMaterialId);
      tracedSid = fb.supplierId;
      tracedName = fb.supplierName;
      tracedPo = fb.poRef;
    }

    const v = tracedSid || tracedName !== 'Unlinked Vendor'
      ? ensureVendor({ supplierId: tracedSid, name: tracedName, streamLabel: 'RM_ADJ' })
      : null;

    if (v) {
      v.rmAdjCount += 1;
      v.rmAdjNetQty = round4(v.rmAdjNetQty + sign * qty);
      v.rmAdjWithTax = round2(v.rmAdjWithTax + sign * withTax);
    }

    rmAdjustments.push({
      id: adj.id,
      date: toIsoDate(adj.createdAt),
      rmCode: m?.code || adj.rawMaterial?.code || 'RM',
      rmName: adj.rawMaterial?.name || m?.name || 'Raw Material',
      uom: adj.rawMaterial?.unitId || m?.uom || 'unit',
      supplierName: v?.name || tracedName,
      sourcePoRef: tracedPo,
      type: isAdd ? 'ADDITION' : 'SUBTRACTION',
      quantity: qty,
      signedQty: round4(sign * qty),
      exclTax,
      taxAmt,
      withTax,
      notes: adj.notes || '—',
      createdBy: adj.user?.name || 'Admin',
    });
  }

  const rmWastage = (rmWasteItemsRaw || [])
    .filter((w) => inDateScope(w.waste?.date || w.createdAt))
    .map((w) => {
      const m = rmById.get(w.rawMaterialId);
      const q = round4(w.quantity);
      const rEx = toNum(m?.rateWithoutTax ?? w.rawMaterial?.ratePerUnit);
      const rIn = toNum(m?.rateWithTax ?? w.rawMaterial?.ratePerUnit);
      const exclTax = round2(q * rEx);
      const withTax = round2(q * rIn);
      const fb = defaultVendorByRmId.get(w.rawMaterialId);
      const v = fb ? ensureVendor({ supplierId: fb.supplierId, name: fb.supplierName, streamLabel: 'RM_WASTE' }) : null;
      if (v) {
        v.rmWasteCount += 1;
        v.rmWasteWithTax = round2(v.rmWasteWithTax + withTax);
      }
      return {
        id: w.id,
        referenceNo: w.waste?.referenceNo || 'WASTE',
        date: toIsoDate(w.waste?.date || w.createdAt),
        rmCode: w.rawMaterial?.code || m?.code || 'RM',
        rmName: w.rawMaterial?.name || m?.name || 'Raw Material',
        supplierName: v?.name || 'Unlinked Vendor',
        quantity: q,
        exclTax,
        taxAmt: round2(Math.max(0, withTax - exclTax)),
        withTax,
        notes: w.remarks || w.waste?.note || '—',
      };
    });

  const purchaseReturns = (purchaseReturnsRaw || [])
    .filter((pr) => inDateScope(pr.returnDate || pr.createdAt))
    .map((pr) => {
      const qty = round4(pr.returnQty);
      const poQty = toNum(pr.po?.quantity);
      const poEx = toNum(pr.po?.subtotal);
      const poIn = toNum(pr.po?.grandTotal);
      const exclTax = poQty > 0 ? round2((qty / poQty) * poEx) : 0;
      const withTax = poQty > 0 ? round2((qty / poQty) * poIn) : 0;
      const v = ensureVendor({
        supplierId: pr.po?.supplierId,
        name: pr.po?.supplier?.name || 'Return Supplier',
        streamLabel: 'PUR_RET',
      });
      v.purchaseReturnCount += 1;
      v.purchaseReturnQty = round4(v.purchaseReturnQty + qty);
      v.purchaseReturnValue = round2(v.purchaseReturnValue + withTax);
      return {
        id: pr.id,
        referenceNo: pr.referenceNo,
        debitNoteNumber: pr.debitNoteNumber || '—',
        poRef: pr.po?.referenceNo || '—',
        grnRef: pr.grn?.referenceNo || '—',
        supplierName: v.name,
        date: toIsoDate(pr.returnDate || pr.createdAt),
        returnQty: qty,
        uom: pr.uom || 'unit',
        returnReason: pr.returnReason,
        exclTax,
        taxAmt: round2(Math.max(0, withTax - exclTax)),
        withTax,
        status: pr.status || 'PENDING',
        createdBy: pr.creator?.name || 'Staff',
      };
    });

  const productAdjustments = (prodAdjustmentsRaw || [])
    .filter((pa) => inDateScope(pa.createdAt))
    .map((pa) => {
      const q = Math.abs(round4(pa.quantity));
      const isAdd = String(pa.type || '').toUpperCase().includes('ADD');
      const unitSale = toNum(pa.product?.salePrice);
      const unitCost = toNum(pa.product?.totalCost);
      const exclTax = round2(q * unitSale);
      const withTax = round2(exclTax * 1.05);
      return {
        id: pa.id,
        date: toIsoDate(pa.createdAt),
        code: pa.product?.code || 'PROD',
        name: pa.product?.name || 'Finished Product',
        type: isAdd ? 'ADDITION' : 'SUBTRACTION',
        quantity: q,
        exclTax,
        taxAmt: round2(withTax - exclTax),
        withTax,
        costValue: round2(q * unitCost),
        notes: pa.notes || '—',
        createdBy: pa.user?.name || 'Admin',
      };
    });

  const productWastage = (prodWastageRaw || [])
    .filter((pw) => inDateScope(pw.date || pw.createdAt))
    .map((pw) => ({
      id: pw.id,
      referenceNo: pw.referenceNo || 'PWASTE',
      date: toIsoDate(pw.date || pw.createdAt),
      code: pw.product?.code || 'PROD',
      name: pw.product?.name || 'Finished Product',
      quantity: round4(pw.quantity),
      reason: pw.reason || pw.note || '—',
      createdBy: pw.creator?.name || 'Staff',
    }));

  // ── 6. Finalize Vendor Leaderboard & Combined Spend Totals ─────────────────
  let grandCombinedWithTax = 0;
  const allVendors = [...vendorMap.values()].map((v) => {
    const assetEffectiveExcl = v.assetPoExclTax > 0 ? v.assetPoExclTax : v.assetsCapitalizedCost;
    const assetEffectiveTax = v.assetPoTaxAmt;
    const assetEffectiveWith = v.assetPoWithTax > 0 ? v.assetPoWithTax : v.assetsCapitalizedCost;

    const combinedDocsCount = v.rmPoCount + v.assetPoCount + v.expenseCount;
    const combinedExclTax = round2(v.rmPoExclTax + assetEffectiveExcl + v.expenseExclTax);
    const combinedTaxAmt = round2(v.rmPoTaxAmt + assetEffectiveTax + v.expenseTaxAmt);
    const combinedWithTax = round2(v.rmPoWithTax + assetEffectiveWith + v.expenseWithTax);
    const combinedPaid = round2(v.rmPoPaid + v.assetInvoicePaid + v.expensePaid);
    const combinedDue = round2(v.rmPoDue + v.assetInvoiceDue + v.expenseDue);
    grandCombinedWithTax = round2(grandCombinedWithTax + combinedWithTax);

    return {
      ...v,
      streamsList: [...v.streams],
      streamsLabel: [...v.streams].join(', ') || 'Registered Master',
      assetEffectiveWith,
      combinedDocsCount,
      combinedExclTax,
      combinedTaxAmt,
      combinedWithTax,
      combinedPaid,
      combinedDue,
    };
  });

  const unifiedVendors = allVendors
    .map((v) => ({
      ...v,
      sharePct: grandCombinedWithTax > 0 ? round2((v.combinedWithTax / grandCombinedWithTax) * 100) : 0,
    }))
    .sort((a, b) => (b.combinedWithTax - a.combinedWithTax) || (b.rmLotsStockWithTax - a.rmLotsStockWithTax) || a.name.localeCompare(b.name))
    .map((v, idx) => ({ rank: idx + 1, ...v }));

  const topCombinedVendors = unifiedVendors.filter((v) => v.combinedWithTax > 0);
  const topRmVendors = unifiedVendors
    .filter((v) => v.rmPoWithTax > 0 || v.rmPoCount > 0)
    .sort((a, b) => b.rmPoWithTax - a.rmPoWithTax)
    .map((v, idx) => ({ ...v, streamRank: idx + 1 }));
  const topAssetVendors = unifiedVendors
    .filter((v) => v.assetEffectiveWith > 0 || v.assetPoCount > 0 || v.assetsCount > 0)
    .sort((a, b) => b.assetEffectiveWith - a.assetEffectiveWith)
    .map((v, idx) => ({ ...v, streamRank: idx + 1 }));
  const topExpenseVendors = unifiedVendors
    .filter((v) => v.expenseWithTax > 0 || v.expenseCount > 0)
    .sort((a, b) => b.expenseWithTax - a.expenseWithTax)
    .map((v, idx) => ({ ...v, streamRank: idx + 1 }));

  // ── 7. Summary Aggregations ────────────────────────────────────────────────
  const activeRmPoRows = rmPoRows.filter((p) => !p.isDeleted);
  const deletedRmPoRows = rmPoRows.filter((p) => p.isDeleted);

  const rmSum = {
    activeCount: activeRmPoRows.length,
    deletedCount: deletedRmPoRows.length,
    exclTax: round2(activeRmPoRows.reduce((s, p) => s + p.exclTax, 0)),
    taxAmt: round2(activeRmPoRows.reduce((s, p) => s + p.taxAmt, 0)),
    otherAndRound: round2(activeRmPoRows.reduce((s, p) => s + p.otherAndRound, 0)),
    withTax: round2(activeRmPoRows.reduce((s, p) => s + p.withTax, 0)),
    paidAmount: round2(activeRmPoRows.reduce((s, p) => s + p.paidAmount, 0)),
    dueAmount: round2(activeRmPoRows.reduce((s, p) => s + p.dueAmount, 0)),
    grnCount: activeRmPoRows.reduce((s, p) => s + p.grnCount, 0),
    quotationsCount: (rmQuotsRaw || []).length,
    topVendor: topRmVendors[0] ? { name: topRmVendors[0].name, amount: topRmVendors[0].rmPoWithTax, count: topRmVendors[0].rmPoCount } : null,
  };

  const activeAssetPos = assetPoRows.filter((p) => String(p.status).toUpperCase() !== 'CANCELLED');
  const assetSum = {
    poCount: activeAssetPos.length,
    grpoCount: assetGrpoRows.length,
    invoiceCount: assetInvoiceRows.length,
    assetsCount: assetRegisterRows.length,
    exclTax: round2(activeAssetPos.reduce((s, p) => s + p.exclTax, 0)),
    taxAmt: round2(activeAssetPos.reduce((s, p) => s + p.taxAmt, 0)),
    withTax: round2(activeAssetPos.reduce((s, p) => s + p.withTax, 0)),
    capitalizedCost: round2(assetRegisterRows.reduce((s, a) => s + a.capitalizedCost, 0)),
    bookValue: round2(assetRegisterRows.reduce((s, a) => s + a.bookValue, 0)),
    invoicedTotal: round2(assetInvoiceRows.reduce((s, i) => s + i.withTax, 0)),
    invoicedPaid: round2(assetInvoiceRows.reduce((s, i) => s + i.paidAmount, 0)),
    invoicedDue: round2(assetInvoiceRows.reduce((s, i) => s + i.dueAmount, 0)),
    topVendor: topAssetVendors[0] ? { name: topAssetVendors[0].name, amount: topAssetVendors[0].assetEffectiveWith, count: topAssetVendors[0].assetPoCount || topAssetVendors[0].assetsCount } : null,
  };

  const expVendorSum = {
    count: vendorExpenseRows.length,
    exclTax: round2(vendorExpenseRows.reduce((s, e) => s + e.exclTax, 0)),
    taxAmt: round2(vendorExpenseRows.reduce((s, e) => s + e.gstAmt, 0)),
    withTax: round2(vendorExpenseRows.reduce((s, e) => s + e.withTax, 0)),
    paidAmount: round2(vendorExpenseRows.reduce((s, e) => s + e.paidAmount, 0)),
    dueAmount: round2(vendorExpenseRows.reduce((s, e) => s + e.dueAmount, 0)),
    topVendor: topExpenseVendors[0] ? { name: topExpenseVendors[0].name, amount: topExpenseVendors[0].expenseWithTax, count: topExpenseVendors[0].expenseCount } : null,
  };

  const expAllSum = {
    count: allExpenseRows.length,
    exclTax: round2(allExpenseRows.reduce((s, e) => s + e.exclTax, 0)),
    taxAmt: round2(allExpenseRows.reduce((s, e) => s + e.gstAmt, 0)),
    withTax: round2(allExpenseRows.reduce((s, e) => s + e.withTax, 0)),
    paidAmount: round2(allExpenseRows.reduce((s, e) => s + e.paidAmount, 0)),
    dueAmount: round2(allExpenseRows.reduce((s, e) => s + e.dueAmount, 0)),
  };

  const combinedVendorSpend = {
    exclTax: round2(rmSum.exclTax + assetSum.exclTax + expVendorSum.exclTax),
    taxAmt: round2(rmSum.taxAmt + assetSum.taxAmt + expVendorSum.taxAmt),
    withTax: round2(rmSum.withTax + assetSum.withTax + expVendorSum.withTax),
    paidAmount: round2(rmSum.paidAmount + assetSum.invoicedPaid + expVendorSum.paidAmount),
    dueAmount: round2(rmSum.dueAmount + assetSum.invoicedDue + expVendorSum.dueAmount),
    docsCount: rmSum.activeCount + assetSum.poCount + expVendorSum.count,
    topVendor: topCombinedVendors[0] ? { name: topCombinedVendors[0].name, amount: topCombinedVendors[0].combinedWithTax, sharePct: topCombinedVendors[0].sharePct } : null,
  };

  const adjustmentsSum = {
    rmLotsCount: vendorRmLots.length,
    rmLotsStockWithTax: round2(vendorRmLots.reduce((s, l) => s + l.withTax, 0)),
    rmLotsExpiredWithTax: round2(vendorRmLots.filter((l) => l.isExpired).reduce((s, l) => s + l.withTax, 0)),
    rmAdjCount: rmAdjustments.length,
    rmAdjNetWithTax: round2(rmAdjustments.reduce((s, a) => s + (a.type === 'ADDITION' ? a.withTax : -a.withTax), 0)),
    rmWasteCount: rmWastage.length,
    rmWasteWithTax: round2(rmWastage.reduce((s, w) => s + w.withTax, 0)),
    purchaseReturnCount: purchaseReturns.length,
    purchaseReturnWithTax: round2(purchaseReturns.reduce((s, p) => s + p.withTax, 0)),
    prodAdjCount: productAdjustments.length,
    prodAdjWithTax: round2(productAdjustments.reduce((s, p) => s + p.withTax, 0)),
    prodWasteCount: productWastage.length,
  };

  const suppliersMasterSum = {
    totalRegistered: (suppliersRaw || []).length,
    activeRegistered: (suppliersRaw || []).filter((s) => String(s.status || '').toUpperCase() === 'ACTIVE').length,
    withGstinCount: (suppliersRaw || []).filter((s) => Boolean(normalizeGstin(s.gstin))).length,
    activeTransactingVendors: topCombinedVendors.length,
    totalUnifiedVendors: unifiedVendors.length,
  };

  // ── 8. 9 Interactive Comparison Charts ─────────────────────────────────────
  const streamComparisonChart = [
    { name: 'RM Direct POs', exclTax: rmSum.exclTax, taxAmt: rmSum.taxAmt, withTax: rmSum.withTax, docs: rmSum.activeCount },
    { name: 'Asset Management', exclTax: assetSum.exclTax, taxAmt: assetSum.taxAmt, withTax: assetSum.withTax, docs: assetSum.poCount },
    { name: 'Vendor Expenses', exclTax: expVendorSum.exclTax, taxAmt: expVendorSum.taxAmt, withTax: expVendorSum.withTax, docs: expVendorSum.count },
    { name: 'All Expenses (Incl Int)', exclTax: expAllSum.exclTax, taxAmt: expAllSum.taxAmt, withTax: expAllSum.withTax, docs: expAllSum.count },
  ];

  const topOverallChart = topCombinedVendors.slice(0, 12).map((v) => ({
    name: v.name,
    rmPoWithTax: v.rmPoWithTax,
    assetWithTax: v.assetEffectiveWith,
    expenseWithTax: v.expenseWithTax,
    combinedWithTax: v.combinedWithTax,
  }));

  const topRmVendorsChart = topRmVendors.slice(0, 12).map((v) => ({
    name: v.name,
    exclTax: v.rmPoExclTax,
    taxAmt: v.rmPoTaxAmt,
    withTax: v.rmPoWithTax,
    dueAmount: v.rmPoDue,
  }));

  const topAssetVendorsChart = topAssetVendors.slice(0, 10).map((v) => ({
    name: v.name,
    poExclTax: v.assetPoExclTax,
    poTaxAmt: v.assetPoTaxAmt,
    poWithTax: v.assetEffectiveWith,
    capitalizedCost: v.assetsCapitalizedCost,
  }));

  const topExpenseVendorsChart = topExpenseVendors.slice(0, 12).map((v) => ({
    name: v.name,
    exclTax: v.expenseExclTax,
    taxAmt: v.expenseTaxAmt,
    withTax: v.expenseWithTax,
    dueAmount: v.expenseDue,
  }));

  const paymentSettlementChart = [
    { name: 'RM POs', paidAmount: rmSum.paidAmount, dueAmount: rmSum.dueAmount, withTax: rmSum.withTax },
    { name: 'Vendor Expenses', paidAmount: expVendorSum.paidAmount, dueAmount: expVendorSum.dueAmount, withTax: expVendorSum.withTax },
    { name: 'Asset Invoices', paidAmount: assetSum.invoicedPaid, dueAmount: assetSum.invoicedDue, withTax: assetSum.invoicedTotal },
  ];

  const expenseCategoriesSummary = [...expenseCatMap.values()].sort((a, b) => b.withTax - a.withTax);
  const expenseByCategoryChart = expenseCategoriesSummary.slice(0, 12).map((c) => ({
    name: c.category,
    vendorWithTax: c.vendorWithTax,
    internalWithTax: round2(Math.max(0, c.withTax - c.vendorWithTax)),
    withTax: c.withTax,
  }));

  const monthlySpendTrendChart = [...monthlyTimelineMap.values()].sort((a, b) => a.name.localeCompare(b.name));

  const vendorLotHealthChart = unifiedVendors
    .filter((v) => v.rmLotsStockWithTax > 0 || v.rmLotsExpiredWithTax > 0 || Math.abs(v.rmAdjWithTax) > 0)
    .sort((a, b) => b.rmLotsStockWithTax - a.rmLotsStockWithTax)
    .slice(0, 12)
    .map((v) => ({
      name: v.name,
      activeStockWithTax: round2(Math.max(0, v.rmLotsStockWithTax - v.rmLotsExpiredWithTax)),
      expiredStockWithTax: v.rmLotsExpiredWithTax,
      adjImpact: Math.abs(v.rmAdjWithTax),
      withTax: v.rmLotsStockWithTax,
    }));

  return {
    snapshotTimestamp: fetchedAt,
    periodLabel: dateRange.label,
    periodPreset: dateRange.preset,
    periodDateRange: isAllTime
      ? 'All-Time Unified Suppliers, RM POs, Assets, Expenses & Adjustments Audit'
      : `${dateRange.startDate.toISOString().slice(0, 10)} → ${dateRange.endDate.toISOString().slice(0, 10)}`,
    filterInfo: {
      preset: dateRange.preset,
      label: dateRange.label,
      startDate: dateRange.startDate.toISOString(),
      endDate: dateRange.endDate.toISOString(),
    },
    summary: {
      suppliers: suppliersMasterSum,
      combinedSpend: combinedVendorSpend,
      rawMaterials: rmSum,
      assetManagement: assetSum,
      vendorExpenses: expVendorSum,
      allExpenses: expAllSum,
      adjustmentsAndStock: adjustmentsSum,
    },
    topVendors: {
      overall: topCombinedVendors,
      rawMaterials: topRmVendors,
      assetManagement: topAssetVendors,
      expenses: topExpenseVendors,
    },
    vendors: unifiedVendors,
    rmPurchaseOrders: rmPoRows,
    assetPOs: assetPoRows,
    assetGRPOs: assetGrpoRows,
    assetInvoices: assetInvoiceRows,
    assets: assetRegisterRows,
    vendorExpenses: vendorExpenseRows,
    allExpenses: allExpenseRows,
    expenseCategoriesSummary,
    vendorRmLots,
    rmAdjustments,
    rmWastage,
    purchaseReturns,
    productAdjustments,
    productWastage,
    charts: {
      streamComparison: streamComparisonChart,
      topOverall: topOverallChart,
      topRmVendors: topRmVendorsChart,
      topAssetVendors: topAssetVendorsChart,
      topExpenseVendors: topExpenseVendorsChart,
      paymentSettlement: paymentSettlementChart,
      expenseByCategory: expenseByCategoryChart,
      monthlySpendTrend: monthlySpendTrendChart,
      vendorLotHealth: vendorLotHealthChart,
    },
  };
}

module.exports = {
  buildSupplierVendorReport,
  parseRmPoFinancials,
  parseExpenseFinancials,
  normalizeVendorKey,
};
