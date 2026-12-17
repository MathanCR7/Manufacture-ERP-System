const { round2 } = require('../../production/utils/productionCalculation');
const { resolveDateRange } = require('../../../utils/dateRangePresets');
const {
  resolveProductRmBaseQty,
} = require('../../../utils/rmUomNormalize');

// Fallback if buildPoTaxMaps is kept local — keep self-contained so zero brittle cross-file internals
const toNum = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};

const roundN = (v, decimals = 4) => {
  const f = 10 ** decimals;
  return Math.round((toNum(v) + Number.EPSILON) * f) / f;
};

const round4 = (v) => roundN(v, 4);

function toIsoDate(val) {
  if (!val) return null;
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

function normalizeUomLabel(rawUom, fallback = 'pcs') {
  const s = String(rawUom || '').trim();
  if (!s || /^[0-9a-fA-F-]{32,36}$/.test(s)) return fallback;
  return s;
}

function buildPoTaxMaps(posAll = []) {
  const byPoRefRm = new Map();
  const byRmKey = new Map();

  for (const po of posAll || []) {
    const isDeleted = Boolean(po.deletedAt) || String(po.status || '').toUpperCase() === 'DELETED';
    const poRef = po.referenceNo || po.id;
    const items = Array.isArray(po.items) && po.items.length > 0
      ? po.items
      : [{
          id: po.rmId,
          rmId: po.rmId,
          name: po.name,
          quantity: po.quantity,
          unitPrice: toNum(po.quantity) > 0 ? toNum(po.subtotal || po.amount) / toNum(po.quantity) : 0,
          subtotal: po.subtotal || po.amount,
          gstPercentage: po.gstPercentage,
          gstApplicable: po.gstApplicable,
        }];

    const poTaxTotal = toNum(po.orderTax) || (toNum(po.cgst) + toNum(po.sgst) + toNum(po.igst));
    const poSub = toNum(po.subtotal);
    const poGrand = toNum(po.grandTotal || po.amount);
    const poHasTax = poTaxTotal > 0.05 || (poSub > 0 && poGrand > poSub + 0.5);
    const fallbackGstPct = poSub > 0 && poTaxTotal > 0 ? round2((poTaxTotal / poSub) * 100) : 0;

    for (const it of items) {
      const qty = toNum(it.quantity || po.quantity, 1);
      const lineSub = toNum(it.subtotal || it.amount || (qty * toNum(it.unitPrice || it.rate)));
      const unitExcl = toNum(it.unitPrice || it.rate) > 0
        ? toNum(it.unitPrice || it.rate)
        : (qty > 0 && lineSub > 0 ? lineSub / qty : 0);
      const explicitGst = toNum(it.gstPercentage ?? it.gstPercent ?? po.gstPercentage, -1);
      const gstApplicable =
        it.gstApplicable !== false &&
        po.gstApplicable !== false &&
        (poTaxTotal > 0 || explicitGst > 0) &&
        (explicitGst > 0 || fallbackGstPct > 0) &&
        (explicitGst > 0 ? (poHasTax || toNum(it.gstPercentage) > 0) : poHasTax);
      const gstPct = gstApplicable ? (explicitGst >= 0 ? explicitGst : fallbackGstPct) : 0;
      const unitIncl = gstApplicable && gstPct > 0 ? round4(unitExcl * (1 + gstPct / 100)) : round4(unitExcl);
      const rec = {
        poRef,
        gstPct: round2(gstPct),
        gstApplicable: gstApplicable && gstPct > 0,
        rateWithoutTax: round4(unitExcl),
        rateWithTax: unitIncl,
      };
      const keys = [it.rmId, it.rawMaterialId, it.id, it.code, it.name].filter(Boolean);
      for (const k of keys) {
        const cleanK = String(k).trim().toUpperCase();
        if (poRef && !byPoRefRm.has(`${poRef}::${cleanK}`)) {
          byPoRefRm.set(`${poRef}::${cleanK}`, rec);
        }
        if (!isDeleted && !byRmKey.has(cleanK)) {
          byRmKey.set(cleanK, rec);
        }
      }
    }
  }
  return { byPoRefRm, byRmKey };
}

function resolveLineTax(unitRate, lineCost, taxRef, conversionFactor = 1) {
  const booked = round2(lineCost);
  const gstPct = toNum(taxRef?.gstPct, 0);
  if (gstPct <= 0 || !taxRef) {
    return { gstPct: 0, exclTax: booked, tax: 0, withTax: booked };
  }
  const factor = toNum(conversionFactor, 1) > 0 ? toNum(conversionFactor, 1) : 1;
  const effRateBase = toNum(unitRate) * factor;
  const refExcl = toNum(taxRef.rateWithoutTax);
  const refIncl = toNum(taxRef.rateWithTax);

  const diffExcl = Math.min(Math.abs(toNum(unitRate) - refExcl), Math.abs(effRateBase - refExcl));
  const diffIncl = Math.min(Math.abs(toNum(unitRate) - refIncl), Math.abs(effRateBase - refIncl));
  const isBookedExcl = refIncl > refExcl + 0.05 && diffExcl < diffIncl;

  if (isBookedExcl) {
    const tax = round2((booked * gstPct) / 100);
    return { gstPct, exclTax: booked, tax, withTax: round2(booked + tax) };
  }
  const exclTax = round2(booked / (1 + gstPct / 100));
  const tax = round2(Math.max(0, booked - exclTax));
  return { gstPct, exclTax, tax, withTax: booked };
}

/**
 * Classify an added raw material strictly into:
 *  - STICK (wooden sticks e.g. RM-00119 STICK 65 MM, RM-00120 STICK 144 MM)
 *  - PACKING (packing rolls, gallon boxes, cups, covers, wrappers, cartons, labels)
 *  - FLAVOUR (fruit crushes, essences, dry fruits, chocolates, colours, biscuits, spreads)
 */
function classifyAddedMaterialRole(rmCode = '', rmName = '', rmCategory = '') {
  const catLower = String(rmCategory || '').toLowerCase();
  const txt = `${rmCode} ${rmName} ${rmCategory}`.toLowerCase();
  if (catLower.includes('stick') || /\bstick\b/i.test(txt)) {
    return 'STICK';
  }
  if (
    catLower.includes('packing') ||
    /packing\s*roll|gallon\s*box|family\s*pack|sundae\s*cup|matka|cassata|poly\s*cover|wrapper|carton|corrugate|label|spoon|lid|cup/i.test(txt)
  ) {
    return 'PACKING';
  }
  return 'FLAVOUR';
}

/**
 * Normalize a Bulk container / pour format cleanly from day output row metadata
 * (ignoring any stale default mould_id stored while use_mould = false).
 */
function resolveBulkContainerMeta(o = {}) {
  const rawUom = normalizeUomLabel(o.bulk_uom || o.uom_label || o.uom, 'Bulk');
  const norm = rawUom.toLowerCase();
  const packMl = toNum(o.capacity_ml) > 0 && !norm.includes('liter') && !norm.includes('ltr')
    ? toNum(o.capacity_ml)
    : (norm.includes('2,000') || norm.includes('2000') || norm.includes('gallon') ? 2000 : 0);

  if (norm.includes('gallon')) {
    return {
      key: 'BULK-GALLON',
      code: 'BULK-GAL-4L',
      name: 'Bulk Gallon (2,000 ml Mix / 4L Box)',
      uom: 'Gallon',
      packSizeMl: packMl || 2000,
    };
  }
  if (norm === 'l' || norm.includes('liter') || norm.includes('litre') || norm.includes('ltr')) {
    return {
      key: 'BULK-LITER',
      code: 'BULK-LTR',
      name: 'Bulk Direct Liter Pour',
      uom: 'Ltr',
      packSizeMl: 1000,
    };
  }
  if (norm === 'kg' || norm.includes('kilo')) {
    return {
      key: 'BULK-KG',
      code: 'BULK-KG',
      name: 'Bulk Kilogram Pour',
      uom: 'kg',
      packSizeMl: 1000,
    };
  }
  return {
    key: `BULK-${rawUom.toUpperCase()}`,
    code: `BULK-${rawUom.toUpperCase().slice(0, 8)}`,
    name: `Bulk Pour (${rawUom})`,
    uom: rawUom,
    packSizeMl: packMl,
  };
}

async function safeRawQuery(label, promise, fallback = []) {
  try {
    return await promise;
  } catch (err) {
    console.warn(`[MouldBulkReport] Query "${label}" skipped: ${err.message}`);
    return fallback;
  }
}

/**
 * Builds the comprehensive Mould & Bulk Wise Production Audit Report (replaces /reports/product-performance).
 * Reconciles every batch's post-evaporation absorbed base mix cost, flavour cost, stick charges & qty,
 * packing roll/gallon-box charges & qty (with base UOM conversion e.g. 600 pcs/kg), labour, EB,
 * per-mould efficiency (trays, cavities, mix waste), top used moulds, top bulk containers & SKUs,
 * and finished output sales valuation (Excl GST / GST / Incl GST) & stock lots.
 */
async function buildMouldBulkReport(prisma, queryParams = {}) {
  const rawPreset = String(queryParams.datePreset || 'all').toLowerCase().trim() || 'all';
  const { startDate: rangeStart, endDate: rangeEnd, preset, label: periodLabel } = resolveDateRange(
    rawPreset,
    queryParams.startDate,
    queryParams.endDate
  );
  const modeFilter = String(queryParams.mode || 'ALL').trim().toUpperCase(); // ALL | MOULD | BULK
  const rawMouldParam = String(queryParams.mouldCode || '').trim().toUpperCase();
  const mouldFilter = rawMouldParam && rawMouldParam !== 'ALL' ? rawMouldParam : null;
  const rawStatusParam = String(queryParams.status || '').trim();
  const statusFilter = rawStatusParam && rawStatusParam.toUpperCase() !== 'ALL' ? rawStatusParam : null;

  const [
    batchesRaw,
    daysRaw,
    outputsRaw,
    rmLinesRaw,
    mergesRaw,
    mouldsRaw,
    stockLotsRaw,
    posRaw,
    rawMaterialsRaw,
  ] = await Promise.all([
    safeRawQuery(
      'batches',
      prisma.$queryRawUnsafe(`
        SELECT
          pb.id, pb.reference_no, pb.batch_no, pb.production_type, pb.status, pb.qc_status,
          pb.start_date, pb.complete_date, pb.created_at, pb.deleted_at,
          pb.sub_total::float, pb.grand_total::float, pb.labour_total_cost::float,
          pb.eb_total_cost::float, pb.overhead_amt::float, pb.wastage_amt::float,
          pb.merged_pre_evap_ml::float, pb.evaporation_rate_pct::float,
          pb.evaporation_loss_ml::float, pb.net_post_evap_mix_ml::float,
          bm.name AS base_name, bm.code AS base_code
        FROM production_batches pb
        LEFT JOIN base_master bm ON bm.id = pb.base_id
        WHERE pb.deleted_at IS NULL
        ORDER BY COALESCE(pb.start_date, pb.created_at) DESC;
      `)
    ),
    safeRawQuery(
      'days',
      prisma.$queryRawUnsafe(`
        SELECT
          d.id, d.batch_id, d.day_no, d.production_date, d.day_batch_code,
          d.status, d.allocated_mix_ml::float, d.waste_ml::float,
          d.labour_total_cost::float, d.eb_total_cost::float, d.overhead_amt::float
        FROM production_batch_days d
        ORDER BY d.batch_id, d.day_no ASC;
      `)
    ),
    safeRawQuery(
      'dayOutputs',
      prisma.$queryRawUnsafe(`
        SELECT
          o.id, o.batch_id, o.day_id, o.day_no, o.seq,
          o.product_id, p.code AS product_code, COALESCE(o.product_name, p.name) AS product_name,
          c.name AS category_name, sc.name AS subcategory_name,
          COALESCE(o.uom, u.abbreviation, u.name, 'pcs') AS uom_label,
          o.bulk_uom,
          COALESCE(p.sale_price, 0)::float AS sale_price,
          COALESCE(p.cgst, 0)::float AS cgst, COALESCE(p.sgst, 0)::float AS sgst, COALESCE(p.igst, 0)::float AS igst,
          o.product_batch_no, o.product_serial_no,
          o.use_mould, o.mould_id, m.mould_code, m.mould_name, m.mould_category,
          COALESCE(o.capacity_ml, m.capacity_ml, 0)::float AS capacity_ml,
          COALESCE(o.cavities, m.cavity_count, 1)::int AS cavities,
          COALESCE(o.trays, 0)::int AS trays,
          o.waste_mode, o.waste_value::float,
          o.allocated_base_ml::float, o.waste_ml::float,
          o.theoretical_qty::float, o.actual_yield::float, o.reject_output::float,
          o.base_rm_cost::float, o.product_rm_cost::float,
          o.allocated_eb_cost::float, o.allocated_labour_cost::float,
          o.total_cost::float, o.unit_cost::float,
          o.qc_status, o.pushed_to_sales, o.product_rms, o.created_at,
          d.production_date AS day_production_date
        FROM production_batch_day_outputs o
        LEFT JOIN products p ON p.id = o.product_id
        LEFT JOIN "ProductCategory" c ON c.id = p.category_id
        LEFT JOIN product_subcategories sc ON sc.id = p.subcategory_id
        LEFT JOIN "UOM" u ON u.id = p.unit_id
        LEFT JOIN production_moulds m ON m.id = o.mould_id
        LEFT JOIN production_batch_days d ON d.id = o.day_id
        ORDER BY o.batch_id, o.day_no ASC, o.seq ASC;
      `)
    ),
    safeRawQuery(
      'rmLines',
      prisma.$queryRawUnsafe(`
        SELECT
          l.id, l.batch_id, l.raw_material_id, l.lot_id, l.uom, l.density::float,
          l.taken_qty::float, l.required_qty::float, l.unit_rate::float, l.total_cost::float,
          rm.code AS rm_code, rm.name AS rm_name, rm."conversionFactor"::float AS conversion_factor,
          po."referenceNo" AS po_ref
        FROM production_batch_rm_line l
        LEFT JOIN "RawMaterial" rm ON rm.id = l.raw_material_id
        LEFT JOIN "InventoryBatch" ib ON ib.id = l.lot_id
        LEFT JOIN "RawMaterialPO" po ON po.id = ib."poId";
      `)
    ),
    safeRawQuery(
      'merges',
      prisma.$queryRawUnsafe(`
        SELECT batch_id, merged_total_ml::float, evaporation_pct::float,
               evaporated_ml::float, mix_after_evap_ml::float
        FROM production_batch_merge;
      `)
    ),
    safeRawQuery(
      'moulds',
      prisma.$queryRawUnsafe(`
        SELECT id, mould_code, mould_name, mould_category, model_number,
               capacity_ml::float, cavity_count, total_nominal_capacity_ml::float,
               total_sets_in_plant, machine_type, material, status, linked_raw_materials
        FROM production_moulds
        ORDER BY mould_code ASC;
      `)
    ),
    safeRawQuery(
      'stockLots',
      prisma.$queryRawUnsafe(`
        SELECT l.id, l.batch_id, l.day_output_id, l.product_id,
               l.initial_qty::float, l.remaining_qty::float, l.unit_cost::float, l.product_batch_no
        FROM finished_product_stock_lots l
        LEFT JOIN production_batches pb ON pb.id = l.batch_id
        WHERE pb.id IS NULL OR pb.deleted_at IS NULL;
      `)
    ),
    prisma.rawMaterialPO?.findMany
      ? safeRawQuery(
          'pos',
          prisma.rawMaterialPO.findMany({
            include: { supplier: { select: { name: true } } },
            orderBy: { createdAt: 'desc' },
          })
        )
      : [],
    prisma.rawMaterial?.findMany
      ? safeRawQuery(
          'rawMaterials',
          prisma.rawMaterial.findMany({
            include: { category: { select: { name: true } } },
          })
        )
      : [],
  ]);

  const { byPoRefRm, byRmKey } = buildPoTaxMaps(posRaw);
  const rmMasterMap = new Map((rawMaterialsRaw || []).map((r) => [r.id, r]));
  const rmByCodeMap = new Map((rawMaterialsRaw || []).map((r) => [String(r.code || '').toUpperCase(), r]));
  const mergeByBatch = new Map((mergesRaw || []).map((m) => [m.batch_id, m]));
  const lotsByDayOutId = new Map();
  for (const l of stockLotsRaw || []) {
    if (l.day_output_id) lotsByDayOutId.set(l.day_output_id, l);
  }

  // Filter batches by datePreset and status
  const activeBatches = (batchesRaw || []).filter((b) => {
    const dt = new Date(b.start_date || b.created_at);
    if (preset !== 'all' && (dt < rangeStart || dt > rangeEnd)) return false;
    if (statusFilter && String(b.status || '').toLowerCase() !== statusFilter.toLowerCase()) return false;
    return true;
  });
  const activeBatchIds = new Set(activeBatches.map((b) => b.id));
  const batchById = new Map(activeBatches.map((b) => [b.id, b]));

  // Pre-compute per-batch Base Mix Cost (Post-Evaporation absorbed rate & tax ratio) + Day OH
  const rmLinesByBatch = new Map();
  for (const rl of rmLinesRaw || []) {
    if (!activeBatchIds.has(rl.batch_id)) continue;
    if (!rmLinesByBatch.has(rl.batch_id)) rmLinesByBatch.set(rl.batch_id, []);
    rmLinesByBatch.get(rl.batch_id).push(rl);
  }

  const outputsByBatch = new Map();
  const outputsByDay = new Map();
  for (const o of outputsRaw || []) {
    if (!activeBatchIds.has(o.batch_id)) continue;
    if (!outputsByBatch.has(o.batch_id)) outputsByBatch.set(o.batch_id, []);
    outputsByBatch.get(o.batch_id).push(o);
    if (o.day_id) {
      if (!outputsByDay.has(o.day_id)) outputsByDay.set(o.day_id, []);
      outputsByDay.get(o.day_id).push(o);
    }
  }

  const daysByBatch = new Map();
  const dayById = new Map();
  for (const d of daysRaw || []) {
    if (!activeBatchIds.has(d.batch_id)) continue;
    if (!daysByBatch.has(d.batch_id)) daysByBatch.set(d.batch_id, []);
    daysByBatch.get(d.batch_id).push(d);
    dayById.set(d.id, d);
  }

  const batchBaseEconomics = new Map();
  for (const pb of activeBatches) {
    const mergeInfo = mergeByBatch.get(pb.id);
    const bRmLines = rmLinesByBatch.get(pb.id) || [];
    const bOuts = outputsByBatch.get(pb.id) || [];

    let baseCostBooked = 0;
    let baseExclTax = 0;
    let baseTaxAmt = 0;
    let baseWithTax = 0;

    for (const rl of bRmLines) {
      const taken = round4(rl.taken_qty || rl.required_qty);
      const rate = toNum(rl.unit_rate);
      const lCost = round2(toNum(rl.total_cost) > 0 ? rl.total_cost : taken * rate);
      const poKey = rl.po_ref && rl.raw_material_id ? `${rl.po_ref}::${String(rl.raw_material_id).toUpperCase()}` : null;
      const taxRef =
        (poKey && byPoRefRm.get(poKey)) ||
        byRmKey.get(String(rl.raw_material_id || '').toUpperCase()) ||
        byRmKey.get(String(rl.rm_code || '').toUpperCase()) ||
        byRmKey.get(String(rl.rm_name || '').toUpperCase()) ||
        null;
      const split = resolveLineTax(rate, lCost, taxRef, rl.conversion_factor || 1);
      baseCostBooked = round2(baseCostBooked + lCost);
      baseExclTax = round2(baseExclTax + split.exclTax);
      baseTaxAmt = round2(baseTaxAmt + split.tax);
      baseWithTax = round2(baseWithTax + split.withTax);
    }

    const totalOutMixMl = bOuts.reduce((s, o) => s + toNum(o.allocated_base_ml), 0);
    const postEvapPoolMl = toNum(mergeInfo?.mix_after_evap_ml || pb.net_post_evap_mix_ml || totalOutMixMl);
    const denomMl = postEvapPoolMl > 0 ? postEvapPoolMl : (totalOutMixMl > 0 ? totalOutMixMl : 1);

    const absorbedRatePerMl = baseCostBooked > 0 ? (baseCostBooked / denomMl) : 0;
    const baseExclRatio = baseCostBooked > 0 ? (baseExclTax / baseCostBooked) : 1;
    const baseTaxRatio = baseCostBooked > 0 ? (baseTaxAmt / baseCostBooked) : 0;
    const baseInclRatio = baseCostBooked > 0 ? (baseWithTax / baseCostBooked) : 1;

    // Distribute any leftover rounding difference on the final output of the batch so 100% reconciles
    batchBaseEconomics.set(pb.id, {
      batch: pb,
      baseCostBooked,
      postEvapPoolMl: denomMl,
      absorbedRatePerMl,
      baseExclRatio,
      baseTaxRatio,
      baseInclRatio,
      overheadTotal: toNum(pb.overhead_amt),
    });
  }

  // Compute day overhead allocation share & normalize outputs into run records
  const runRecords = [];
  const stickPackAggregateMap = new Map();
  const stickPackByFormatMap = new Map();
  const mouldMasterByCode = new Map();
  const mouldGroupsMap = new Map();

  // Seed EVERY master mould from `production_moulds` (even 0-run moulds like SG-8115)
  for (const mm of mouldsRaw || []) {
    const code = String(mm.mould_code || '').toUpperCase();
    if (!code) continue;
    mouldMasterByCode.set(code, mm);
    const linked = Array.isArray(mm.linked_raw_materials) ? mm.linked_raw_materials : [];
    const linkedLabels = linked
      .map((l) => `${l.rmCode || l.code}: ${l.rmName || l.name} (${l.uom || 'pcs'})`)
      .join(' + ');

    mouldGroupsMap.set(code, {
      id: mm.id,
      mouldCode: code,
      mouldName: mm.mould_name || code,
      mouldCategory: mm.mould_category || 'Standard Mould',
      modelNumber: mm.model_number || code,
      capacityMl: toNum(mm.capacity_ml),
      cavities: toNum(mm.cavity_count, 1),
      nominalTrayMl: toNum(mm.total_nominal_capacity_ml || (toNum(mm.capacity_ml) * toNum(mm.cavity_count, 1))),
      setsInPlant: toNum(mm.total_sets_in_plant),
      machineType: mm.machine_type || 'Brine Tank Line',
      material: mm.material || 'SS 304',
      status: mm.status || 'ACTIVE',
      linkedRmSpec: linkedLabels || '—',
      batchesSet: new Set(),
      daysSet: new Set(),
      productsSet: new Set(),
      runsCount: 0,
      trays: 0,
      mixUsedMl: 0,
      wasteMl: 0,
      plannedQty: 0,
      goodQty: 0,
      rejectQty: 0,
      baseMixCost: 0,
      storedBaseCost: 0,
      flavourCost: 0,
      stickQty: 0,
      stickCost: 0,
      packingQtyEntry: 0,
      packingQtyBase: 0,
      packingCost: 0,
      addedRmCost: 0,
      labourCost: 0,
      ebCost: 0,
      overheadCost: 0,
      matExclTax: 0,
      matTax: 0,
      matWithTax: 0,
      totalCost: 0,
      storedTotalCost: 0,
      saleExclGst: 0,
      saleTax: 0,
      saleInclGst: 0,
      lotRemainingQty: 0,
      lotInitialQty: 0,
      stickNamesSet: new Set(),
      packingNamesSet: new Set(),
      mouldProductMap: new Map(),
      batchHistoryMap: new Map(),
    });
  }

  const bulkGroupsMap = new Map();
  const bulkProductMap = new Map();
  const bulkCategoryMap = new Map();

  for (const pb of activeBatches) {
    const econ = batchBaseEconomics.get(pb.id);
    const bOuts = outputsByBatch.get(pb.id) || [];
    const totalBatchMix = bOuts.reduce((s, o) => s + toNum(o.allocated_base_ml), 0);

    for (let idx = 0; idx < bOuts.length; idx++) {
      const o = bOuts[idx];
      const isMould = Boolean(o.use_mould);
      if (modeFilter === 'MOULD' && !isMould) continue;
      if (modeFilter === 'BULK' && isMould) continue;

      const mixMl = round2(o.allocated_base_ml);
      const wasteMl = round2(o.waste_ml);
      const plannedQty = round4(o.theoretical_qty || o.actual_yield);
      const goodQty = round4(o.actual_yield);
      const rejectQty = round4(o.reject_output);
      const trays = isMould ? toNum(o.trays) : 0;

      const absorbedBaseCost = econ.absorbedRatePerMl > 0
        ? round2(mixMl * econ.absorbedRatePerMl)
        : round2(o.base_rm_cost);
      const storedBaseCost = round2(o.base_rm_cost);

      const baseMatExcl = round2(absorbedBaseCost * econ.baseExclRatio);
      const baseMatTax = round2(absorbedBaseCost * econ.baseTaxRatio);
      const baseMatIncl = round2(absorbedBaseCost * econ.baseInclRatio);

      // Parse product_rms cleanly into Flavour/Mix-In vs Wooden Stick vs Packing Material
      const prms = Array.isArray(o.product_rms) ? o.product_rms : [];
      let flavourCost = 0;
      let stickCost = 0;
      let stickQty = 0;
      let packingCost = 0;
      let packingQtyEntry = 0;
      let packingQtyBase = 0;
      let addMatExcl = 0;
      let addMatTax = 0;
      let addMatIncl = 0;

      const formatKey = isMould
        ? String(o.mould_code || 'MOULD').toUpperCase()
        : resolveBulkContainerMeta(o).key;
      const formatLabel = isMould
        ? `${String(o.mould_code || 'MOULD').toUpperCase()} · ${o.mould_name || 'Mould'}`
        : resolveBulkContainerMeta(o).name;

      if (isMould && mouldFilter && String(o.mould_code || '').toUpperCase() !== mouldFilter) continue;
      if (!isMould && mouldFilter && mouldFilter !== 'ALL') {
        // When user filters for a specific mould code like SG-3006, hide Bulk runs unless All
        if (mouldGroupsMap.has(mouldFilter)) continue;
      }

      const runAddedRms = [];
      for (const prm of prms) {
        const rmId = prm.rawMaterialId || prm.rmId || null;
        const rmCode = String(prm.rawMaterialCode || prm.rmCode || rmMasterMap.get(rmId)?.code || 'RM-ADD').toUpperCase();
        const rmMaster = (rmId && rmMasterMap.get(rmId)) || rmByCodeMap.get(rmCode) || null;
        const rmName = prm.rawMaterialName || prm.rmName || rmMaster?.name || 'Added Ingredient';
        const rmCategory = prm.category || rmMaster?.category?.name || 'Added Materials';

        const entryUom = normalizeUomLabel(prm.uom || rmMaster?.unitId, 'pcs');
        const entryQty = round4(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
        const masterBaseUom = normalizeUomLabel(rmMaster?.unitId || prm.primaryUom || entryUom, entryUom);
        const baseQty = round4(resolveProductRmBaseQty(prm, rmMaster || {
          unitId: masterBaseUom,
          alternateUom: prm.alternateUom,
          conversionFactor: prm.conversionFactor,
        })) || entryQty;

        const unitRate = toNum(prm.unitRate ?? prm.rate ?? 0);
        const lineCost = round2(toNum(prm.totalCost) > 0 ? prm.totalCost : entryQty * unitRate);

        const firstBatchLot = Array.isArray(prm.allocatedBatches) && prm.allocatedBatches[0] ? prm.allocatedBatches[0] : null;
        const poRef = firstBatchLot?.poNumber || null;
        const poKey = poRef && rmId ? `${poRef}::${String(rmId).toUpperCase()}` : null;
        const taxRef =
          (poKey && byPoRefRm.get(poKey)) ||
          byRmKey.get(String(rmId || '').toUpperCase()) ||
          byRmKey.get(rmCode) ||
          byRmKey.get(String(rmName).toUpperCase()) ||
          (toNum(prm.taxPercent) > 0
            ? { gstPct: toNum(prm.taxPercent), rateWithoutTax: unitRate, rateWithTax: unitRate * (1 + toNum(prm.taxPercent) / 100) }
            : null);

        const convFactor = toNum(prm.conversionFactor || rmMaster?.conversionFactor || 1);
        const split = resolveLineTax(unitRate, lineCost, taxRef, convFactor);

        addMatExcl = round2(addMatExcl + split.exclTax);
        addMatTax = round2(addMatTax + split.tax);
        addMatIncl = round2(addMatIncl + split.withTax);

        const roleType = classifyAddedMaterialRole(rmCode, rmName, rmCategory);
        if (roleType === 'STICK') {
          stickCost = round2(stickCost + lineCost);
          stickQty = round4(stickQty + entryQty);
        } else if (roleType === 'PACKING') {
          packingCost = round2(packingCost + lineCost);
          packingQtyEntry = round4(packingQtyEntry + entryQty);
          packingQtyBase = round4(packingQtyBase + baseQty);
        } else {
          flavourCost = round2(flavourCost + lineCost);
        }

        if (roleType === 'STICK' || roleType === 'PACKING') {
          const spKey = `${rmCode}::${roleType}`;
          if (!stickPackAggregateMap.has(spKey)) {
            stickPackAggregateMap.set(spKey, {
              id: spKey,
              rmCode,
              rmName,
              roleType,
              rmCategory,
              entryUom,
              baseUom: masterBaseUom,
              conversionFactor: convFactor > 1 ? convFactor : toNum(rmMaster?.conversionFactor, 1),
              entryQty: 0,
              baseQty: 0,
              outputQtyProduced: 0,
              runsCount: 0,
              exclTax: 0,
              tax: 0,
              withTax: 0,
              bookedCost: 0,
              formatsSet: new Set(),
              lotsSet: new Set(),
              mouldBreakdownMap: new Map(),
            });
          }
          const sp = stickPackAggregateMap.get(spKey);
          sp.entryQty = round4(sp.entryQty + entryQty);
          sp.baseQty = round4(sp.baseQty + baseQty);
          sp.outputQtyProduced = round4(sp.outputQtyProduced + goodQty);
          sp.runsCount += 1;
          sp.exclTax = round2(sp.exclTax + split.exclTax);
          sp.tax = round2(sp.tax + split.tax);
          sp.withTax = round2(sp.withTax + split.withTax);
          sp.bookedCost = round2(sp.bookedCost + lineCost);
          sp.formatsSet.add(formatKey);
          const lotNo = firstBatchLot?.lotNumber || prm.lotBatchNo;
          if (lotNo) sp.lotsSet.add(lotNo);
          if (!sp.mouldBreakdownMap.has(formatKey)) {
            sp.mouldBreakdownMap.set(formatKey, {
              id: `${spKey}::${formatKey}`,
              rmCode,
              rmName,
              roleType,
              formatKey,
              formatLabel,
              isMould,
              entryUom,
              baseUom: masterBaseUom,
              entryQty: 0,
              baseQty: 0,
              outputQty: 0,
              runsCount: 0,
              exclTax: 0,
              tax: 0,
              withTax: 0,
              bookedCost: 0,
            });
          }
          const spf = sp.mouldBreakdownMap.get(formatKey);
          spf.entryQty = round4(spf.entryQty + entryQty);
          spf.baseQty = round4(spf.baseQty + baseQty);
          spf.outputQty = round4(spf.outputQty + goodQty);
          spf.runsCount += 1;
          spf.exclTax = round2(spf.exclTax + split.exclTax);
          spf.tax = round2(spf.tax + split.tax);
          spf.withTax = round2(spf.withTax + split.withTax);
          spf.bookedCost = round2(spf.bookedCost + lineCost);
          stickPackByFormatMap.set(`${spKey}::${formatKey}`, spf);
        }

        runAddedRms.push({
          rmCode,
          rmName,
          roleType,
          entryUom,
          entryQty,
          baseUom: masterBaseUom,
          baseQty,
          unitRate: round4(unitRate),
          bookedCost: lineCost,
          exclTax: split.exclTax,
          tax: split.tax,
          withTax: split.withTax,
        });
      }

      const addedRmCost = round2(flavourCost + stickCost + packingCost || toNum(o.product_rm_cost));
      const labourCost = round2(o.allocated_labour_cost);
      const ebCost = round2(o.allocated_eb_cost);
      const ohShare = totalBatchMix > 0 && econ.overheadTotal > 0 ? round2((mixMl / totalBatchMix) * econ.overheadTotal) : 0;

      const totalCost = round2(absorbedBaseCost + addedRmCost + labourCost + ebCost + ohShare);
      const storedTotalCost = round2(o.total_cost || (storedBaseCost + addedRmCost + labourCost + ebCost + ohShare));
      const unitCost = goodQty > 0 ? round2(totalCost / goodQty) : 0;
      const costPerLiterMix = mixMl > 0 ? round2((totalCost / mixMl) * 1000) : 0;

      const matExclTax = round2(baseMatExcl + addMatExcl);
      const matTax = round2(baseMatTax + addMatTax);
      const matWithTax = round2(baseMatIncl + addMatIncl);

      const salePrice = round2(o.sale_price);
      const prodGstPct = toNum(o.cgst) + toNum(o.sgst) || toNum(o.igst) || 5;
      const saleExclGst = round2(goodQty * salePrice);
      const saleTax = round2((saleExclGst * prodGstPct) / 100);
      const saleInclGst = round2(saleExclGst + saleTax);

      const lotRow = lotsByDayOutId.get(o.id);
      const lotInitQty = round4(lotRow?.initial_qty ?? goodQty);
      const lotRemQty = round4(lotRow?.remaining_qty ?? 0);

      const prodCode = String(o.product_code || 'SKU').trim();
      const prodName = String(o.product_name || 'Finished Product').trim();
      const catName = o.category_name || 'General';
      const subcatName = o.subcategory_name || '—';
      const prodKey = String(prodCode || prodName).trim().toUpperCase();
      const bulkMeta = resolveBulkContainerMeta(o);

      const runRec = {
        id: o.id,
        batchId: pb.id,
        referenceNo: pb.reference_no || pb.batch_no || 'PROD',
        baseName: pb.base_name || 'Standard Formulation',
        dayNo: toNum(o.day_no, 1),
        productionDate: toIsoDate(o.day_production_date || pb.start_date || o.created_at),
        mode: isMould ? 'MOULD' : 'BULK',
        isMould,
        formatKey,
        formatLabel,
        mouldCode: isMould ? formatKey : bulkMeta.code,
        mouldName: isMould ? (o.mould_name || formatKey) : bulkMeta.name,
        capacityMl: isMould ? toNum(o.capacity_ml) : bulkMeta.packSizeMl,
        cavities: isMould ? toNum(o.cavities, 1) : 1,
        trays,
        productId: o.product_id,
        productCode: prodCode,
        productName: prodName,
        category: catName,
        subcategory: subcatName,
        uom: isMould ? normalizeUomLabel(o.uom_label, 'pcs') : bulkMeta.uom,
        productBatchNo: o.product_batch_no || '—',
        mixMl,
        mixLtr: round2(mixMl / 1000),
        wasteMl,
        plannedQty,
        goodQty,
        rejectQty,
        efficiencyPct: plannedQty > 0 ? round2((goodQty / plannedQty) * 100) : (goodQty > 0 ? 100 : 0),
        baseMixCost: absorbedBaseCost,
        storedBaseCost,
        flavourCost,
        stickQty,
        stickCost,
        packingQtyEntry,
        packingQtyBase,
        packingCost,
        addedRmCost,
        labourCost,
        ebCost,
        overheadCost: ohShare,
        matExclTax,
        matTax,
        matWithTax,
        totalCost,
        storedTotalCost,
        unitCost,
        costPerLiterMix,
        salePrice,
        gstPct: prodGstPct,
        saleExclGst,
        saleTax,
        saleInclGst,
        estMargin: round2(saleExclGst - totalCost),
        estMarginPct: saleExclGst > 0 ? round2(((saleExclGst - totalCost) / saleExclGst) * 100) : 0,
        lotInitialQty: lotInitQty,
        lotRemainingQty: lotRemQty,
        addedRms: runAddedRms,
      };
      runRecords.push(runRec);

      if (isMould) {
        const mKey = String(o.mould_code || 'MOULD').toUpperCase();
        if (!mouldGroupsMap.has(mKey)) {
          mouldGroupsMap.set(mKey, {
            id: o.mould_id || mKey,
            mouldCode: mKey,
            mouldName: o.mould_name || mKey,
            mouldCategory: o.mould_category || 'Standard Mould',
            modelNumber: mKey,
            capacityMl: toNum(o.capacity_ml),
            cavities: toNum(o.cavities, 1),
            nominalTrayMl: toNum(o.capacity_ml) * toNum(o.cavities, 1),
            setsInPlant: 0,
            machineType: 'Brine Tank Line',
            material: 'SS 304',
            status: 'ACTIVE',
            linkedRmSpec: '—',
            batchesSet: new Set(),
            daysSet: new Set(),
            productsSet: new Set(),
            runsCount: 0,
            trays: 0,
            mixUsedMl: 0,
            wasteMl: 0,
            plannedQty: 0,
            goodQty: 0,
            rejectQty: 0,
            baseMixCost: 0,
            storedBaseCost: 0,
            flavourCost: 0,
            stickQty: 0,
            stickCost: 0,
            packingQtyEntry: 0,
            packingQtyBase: 0,
            packingCost: 0,
            addedRmCost: 0,
            labourCost: 0,
            ebCost: 0,
            overheadCost: 0,
            matExclTax: 0,
            matTax: 0,
            matWithTax: 0,
            totalCost: 0,
            storedTotalCost: 0,
            saleExclGst: 0,
            saleTax: 0,
            saleInclGst: 0,
            lotRemainingQty: 0,
            lotInitialQty: 0,
            stickNamesSet: new Set(),
            packingNamesSet: new Set(),
            mouldProductMap: new Map(),
            batchHistoryMap: new Map(),
          });
        }
        const mg = mouldGroupsMap.get(mKey);
        mg.batchesSet.add(runRec.referenceNo);
        mg.daysSet.add(`${pb.id}::${o.day_no}`);
        mg.productsSet.add(prodKey);
        mg.runsCount += 1;
        mg.trays += trays;
        mg.mixUsedMl = round2(mg.mixUsedMl + mixMl);
        mg.wasteMl = round2(mg.wasteMl + wasteMl);
        mg.plannedQty = round4(mg.plannedQty + plannedQty);
        mg.goodQty = round4(mg.goodQty + goodQty);
        mg.rejectQty = round4(mg.rejectQty + rejectQty);
        mg.baseMixCost = round2(mg.baseMixCost + absorbedBaseCost);
        mg.storedBaseCost = round2(mg.storedBaseCost + storedBaseCost);
        mg.flavourCost = round2(mg.flavourCost + flavourCost);
        mg.stickQty = round4(mg.stickQty + stickQty);
        mg.stickCost = round2(mg.stickCost + stickCost);
        mg.packingQtyEntry = round4(mg.packingQtyEntry + packingQtyEntry);
        mg.packingQtyBase = round4(mg.packingQtyBase + packingQtyBase);
        mg.packingCost = round2(mg.packingCost + packingCost);
        mg.addedRmCost = round2(mg.addedRmCost + addedRmCost);
        mg.labourCost = round2(mg.labourCost + labourCost);
        mg.ebCost = round2(mg.ebCost + ebCost);
        mg.overheadCost = round2(mg.overheadCost + ohShare);
        mg.matExclTax = round2(mg.matExclTax + matExclTax);
        mg.matTax = round2(mg.matTax + matTax);
        mg.matWithTax = round2(mg.matWithTax + matWithTax);
        mg.totalCost = round2(mg.totalCost + totalCost);
        mg.storedTotalCost = round2(mg.storedTotalCost + storedTotalCost);
        mg.saleExclGst = round2(mg.saleExclGst + saleExclGst);
        mg.saleTax = round2(mg.saleTax + saleTax);
        mg.saleInclGst = round2(mg.saleInclGst + saleInclGst);
        mg.lotInitialQty = round4(mg.lotInitialQty + lotInitQty);
        mg.lotRemainingQty = round4(mg.lotRemainingQty + lotRemQty);

        for (const rrm of runAddedRms) {
          if (rrm.roleType === 'STICK') mg.stickNamesSet.add(`${rrm.rmCode} ${rrm.rmName}`);
          if (rrm.roleType === 'PACKING') mg.packingNamesSet.add(`${rrm.rmCode} ${rrm.rmName}`);
        }

        // Per-product within this mould
        if (!mg.mouldProductMap.has(prodKey)) {
          mg.mouldProductMap.set(prodKey, {
            id: `${mKey}::${prodKey}`,
            mouldCode: mKey,
            productCode: prodCode,
            productName: prodName,
            category: catName,
            runsCount: 0,
            trays: 0,
            mixMl: 0,
            goodQty: 0,
            stickCost: 0,
            packingCost: 0,
            flavourCost: 0,
            baseMixCost: 0,
            labourCost: 0,
            totalCost: 0,
            saleInclGst: 0,
          });
        }
        const mp = mg.mouldProductMap.get(prodKey);
        mp.runsCount += 1;
        mp.trays += trays;
        mp.mixMl = round2(mp.mixMl + mixMl);
        mp.goodQty = round4(mp.goodQty + goodQty);
        mp.stickCost = round2(mp.stickCost + stickCost);
        mp.packingCost = round2(mp.packingCost + packingCost);
        mp.flavourCost = round2(mp.flavourCost + flavourCost);
        mp.baseMixCost = round2(mp.baseMixCost + absorbedBaseCost);
        mp.labourCost = round2(mp.labourCost + labourCost);
        mp.totalCost = round2(mp.totalCost + totalCost);
        mp.saleInclGst = round2(mp.saleInclGst + saleInclGst);

        // Batch history for this mould
        const bhKey = runRec.referenceNo;
        if (!mg.batchHistoryMap.has(bhKey)) {
          mg.batchHistoryMap.set(bhKey, {
            id: `${mKey}::${bhKey}`,
            batchId: pb.id,
            referenceNo: bhKey,
            baseName: pb.base_name || 'Standard',
            startDate: toIsoDate(pb.start_date || pb.created_at),
            runsCount: 0,
            trays: 0,
            mixLtr: 0,
            goodQty: 0,
            stickCost: 0,
            packingCost: 0,
            totalCost: 0,
          });
        }
        const bh = mg.batchHistoryMap.get(bhKey);
        bh.runsCount += 1;
        bh.trays += trays;
        bh.mixLtr = round2(bh.mixLtr + (mixMl / 1000));
        bh.goodQty = round4(bh.goodQty + goodQty);
        bh.stickCost = round2(bh.stickCost + stickCost);
        bh.packingCost = round2(bh.packingCost + packingCost);
        bh.totalCost = round2(bh.totalCost + totalCost);
      } else {
        // BULK grouping (Container Format + Bulk Category + Top Bulk SKU)
        const bKey = bulkMeta.key;
        if (!bulkGroupsMap.has(bKey)) {
          bulkGroupsMap.set(bKey, {
            id: bKey,
            bulkCode: bulkMeta.code,
            bulkName: bulkMeta.name,
            uom: bulkMeta.uom,
            packSizeMl: bulkMeta.packSizeMl,
            batchesSet: new Set(),
            daysSet: new Set(),
            productsSet: new Set(),
            runsCount: 0,
            mixUsedMl: 0,
            wasteMl: 0,
            plannedQty: 0,
            goodQty: 0,
            baseMixCost: 0,
            storedBaseCost: 0,
            flavourCost: 0,
            packingQtyEntry: 0,
            packingQtyBase: 0,
            packingCost: 0,
            addedRmCost: 0,
            labourCost: 0,
            ebCost: 0,
            overheadCost: 0,
            matExclTax: 0,
            matTax: 0,
            matWithTax: 0,
            totalCost: 0,
            storedTotalCost: 0,
            saleExclGst: 0,
            saleTax: 0,
            saleInclGst: 0,
            lotInitialQty: 0,
            lotRemainingQty: 0,
            packingNamesSet: new Set(),
          });
        }
        const bg = bulkGroupsMap.get(bKey);
        bg.batchesSet.add(runRec.referenceNo);
        bg.daysSet.add(`${pb.id}::${o.day_no}`);
        bg.productsSet.add(prodKey);
        bg.runsCount += 1;
        bg.mixUsedMl = round2(bg.mixUsedMl + mixMl);
        bg.wasteMl = round2(bg.wasteMl + wasteMl);
        bg.plannedQty = round4(bg.plannedQty + plannedQty);
        bg.goodQty = round4(bg.goodQty + goodQty);
        bg.baseMixCost = round2(bg.baseMixCost + absorbedBaseCost);
        bg.storedBaseCost = round2(bg.storedBaseCost + storedBaseCost);
        bg.flavourCost = round2(bg.flavourCost + flavourCost);
        bg.packingQtyEntry = round4(bg.packingQtyEntry + packingQtyEntry);
        bg.packingQtyBase = round4(bg.packingQtyBase + packingQtyBase);
        bg.packingCost = round2(bg.packingCost + packingCost);
        bg.addedRmCost = round2(bg.addedRmCost + addedRmCost);
        bg.labourCost = round2(bg.labourCost + labourCost);
        bg.ebCost = round2(bg.ebCost + ebCost);
        bg.overheadCost = round2(bg.overheadCost + ohShare);
        bg.matExclTax = round2(bg.matExclTax + matExclTax);
        bg.matTax = round2(bg.matTax + matTax);
        bg.matWithTax = round2(bg.matWithTax + matWithTax);
        bg.totalCost = round2(bg.totalCost + totalCost);
        bg.storedTotalCost = round2(bg.storedTotalCost + storedTotalCost);
        bg.saleExclGst = round2(bg.saleExclGst + saleExclGst);
        bg.saleTax = round2(bg.saleTax + saleTax);
        bg.saleInclGst = round2(bg.saleInclGst + saleInclGst);
        bg.lotInitialQty = round4(bg.lotInitialQty + lotInitQty);
        bg.lotRemainingQty = round4(bg.lotRemainingQty + lotRemQty);
        for (const rrm of runAddedRms) {
          if (rrm.roleType === 'PACKING') bg.packingNamesSet.add(`${rrm.rmCode} ${rrm.rmName}`);
        }

        // Top Bulk Products aggregation (case-insensitive by SKU + bulk format)
        const bpKey = `${prodKey}::${bKey}`;
        if (!bulkProductMap.has(bpKey)) {
          bulkProductMap.set(bpKey, {
            id: bpKey,
            code: prodCode,
            name: prodName,
            category: catName,
            subcategory: subcatName,
            bulkCode: bulkMeta.code,
            uom: bulkMeta.uom,
            runsCount: 0,
            batchesSet: new Set(),
            mixMl: 0,
            wasteMl: 0,
            goodQty: 0,
            baseMixCost: 0,
            flavourCost: 0,
            packingQty: 0,
            packingCost: 0,
            labourCost: 0,
            ebCost: 0,
            totalCost: 0,
            saleExclGst: 0,
            saleTax: 0,
            saleInclGst: 0,
            lotRemainingQty: 0,
          });
        }
        const bp = bulkProductMap.get(bpKey);
        bp.runsCount += 1;
        bp.batchesSet.add(runRec.referenceNo);
        bp.mixMl = round2(bp.mixMl + mixMl);
        bp.wasteMl = round2(bp.wasteMl + wasteMl);
        bp.goodQty = round4(bp.goodQty + goodQty);
        bp.baseMixCost = round2(bp.baseMixCost + absorbedBaseCost);
        bp.flavourCost = round2(bp.flavourCost + flavourCost);
        bp.packingQty = round4(bp.packingQty + packingQtyEntry);
        bp.packingCost = round2(bp.packingCost + packingCost);
        bp.labourCost = round2(bp.labourCost + labourCost);
        bp.ebCost = round2(bp.ebCost + ebCost);
        bp.totalCost = round2(bp.totalCost + totalCost);
        bp.saleExclGst = round2(bp.saleExclGst + saleExclGst);
        bp.saleTax = round2(bp.saleTax + saleTax);
        bp.saleInclGst = round2(bp.saleInclGst + saleInclGst);
        bp.lotRemainingQty = round4(bp.lotRemainingQty + lotRemQty);

        // Bulk Category aggregation
        if (!bulkCategoryMap.has(catName)) {
          bulkCategoryMap.set(catName, {
            id: catName,
            category: catName,
            runsCount: 0,
            skusSet: new Set(),
            mixMl: 0,
            goodQty: 0,
            packingQty: 0,
            packingCost: 0,
            baseMixCost: 0,
            flavourCost: 0,
            labourCost: 0,
            ebCost: 0,
            totalCost: 0,
            saleExclGst: 0,
            saleTax: 0,
            saleInclGst: 0,
          });
        }
        const bc = bulkCategoryMap.get(catName);
        bc.runsCount += 1;
        bc.skusSet.add(prodKey);
        bc.mixMl = round2(bc.mixMl + mixMl);
        bc.goodQty = round4(bc.goodQty + goodQty);
        bc.packingQty = round4(bc.packingQty + packingQtyEntry);
        bc.packingCost = round2(bc.packingCost + packingCost);
        bc.baseMixCost = round2(bc.baseMixCost + absorbedBaseCost);
        bc.flavourCost = round2(bc.flavourCost + flavourCost);
        bc.labourCost = round2(bc.labourCost + labourCost);
        bc.ebCost = round2(bc.ebCost + ebCost);
        bc.totalCost = round2(bc.totalCost + totalCost);
        bc.saleExclGst = round2(bc.saleExclGst + saleExclGst);
        bc.saleTax = round2(bc.saleTax + saleTax);
        bc.saleInclGst = round2(bc.saleInclGst + saleInclGst);
      }
    }
  }

  // Finalize Mould Summary List (apply optional mouldFilter or modeFilter)
  const mouldSummaryRaw = [...mouldGroupsMap.values()]
    .filter((mg) => {
      if (modeFilter === 'BULK') return false;
      if (mouldFilter && mg.mouldCode !== mouldFilter) return false;
      return true;
    })
    .map((mg) => {
      const mixLtr = round2(mg.mixUsedMl / 1000);
      const stickPackTotal = round2(mg.stickCost + mg.packingCost);
      const convCost = round2(mg.labourCost + mg.ebCost + mg.overheadCost);
      const estProfit = round2(mg.saleExclGst - mg.totalCost);
      const estMarginPct = mg.saleExclGst > 0 ? round2((estProfit / mg.saleExclGst) * 100) : 0;
      const avgUnitCost = mg.goodQty > 0 ? round2(mg.totalCost / mg.goodQty) : 0;
      const stickCostPerPc = mg.goodQty > 0 ? round4(mg.stickCost / mg.goodQty) : 0;
      const packingCostPerPc = mg.goodQty > 0 ? round4(mg.packingCost / mg.goodQty) : 0;

      const products = [...mg.mouldProductMap.values()]
        .map((p) => ({
          ...p,
          mixLtr: round2(p.mixMl / 1000),
          unitCost: p.goodQty > 0 ? round2(p.totalCost / p.goodQty) : 0,
        }))
        .sort((a, b) => b.goodQty - a.goodQty);

      return {
        id: mg.id,
        mouldCode: mg.mouldCode,
        mouldName: mg.mouldName,
        mouldCategory: mg.mouldCategory,
        capacityMl: mg.capacityMl,
        cavities: mg.cavities,
        nominalTrayMl: mg.nominalTrayMl,
        setsInPlant: mg.setsInPlant,
        machineType: mg.machineType,
        linkedRmSpec: mg.linkedRmSpec,
        status: mg.status,
        batchesCount: mg.batchesSet.size,
        daysCount: mg.daysSet.size,
        productsCount: mg.productsSet.size,
        runsCount: mg.runsCount,
        trays: mg.trays,
        mixUsedMl: mg.mixUsedMl,
        mixUsedLtr: mixLtr,
        wasteMl: mg.wasteMl,
        wastePct: mg.mixUsedMl > 0 ? round2((mg.wasteMl / mg.mixUsedMl) * 100) : 0,
        plannedQty: mg.plannedQty,
        goodQty: mg.goodQty,
        rejectQty: mg.rejectQty,
        efficiencyPct: mg.plannedQty > 0 ? round2((mg.goodQty / mg.plannedQty) * 100) : (mg.goodQty > 0 ? 100 : 0),
        baseMixCost: mg.baseMixCost,
        storedBaseCost: mg.storedBaseCost,
        flavourCost: mg.flavourCost,
        stickQty: mg.stickQty,
        stickCost: mg.stickCost,
        stickCostPerPc,
        packingQtyEntry: mg.packingQtyEntry,
        packingQtyBase: mg.packingQtyBase,
        packingCost: mg.packingCost,
        packingCostPerPc,
        stickAndPackingCost: stickPackTotal,
        addedRmCost: mg.addedRmCost,
        labourCost: mg.labourCost,
        ebCost: mg.ebCost,
        overheadCost: mg.overheadCost,
        conversionCost: convCost,
        matExclTax: mg.matExclTax,
        matTax: mg.matTax,
        matWithTax: mg.matWithTax,
        totalExclTax: round2(mg.matExclTax + convCost),
        totalWithTax: round2(mg.matWithTax + convCost),
        totalCost: mg.totalCost,
        storedTotalCost: mg.storedTotalCost,
        avgUnitCost,
        costPerLiterMix: mixLtr > 0 ? round2(mg.totalCost / mixLtr) : 0,
        saleExclGst: mg.saleExclGst,
        saleTax: mg.saleTax,
        saleInclGst: mg.saleInclGst,
        estProfit,
        estMarginPct,
        lotInitialQty: mg.lotInitialQty,
        lotRemainingQty: mg.lotRemainingQty,
        stickMaterialsLabel: [...mg.stickNamesSet].join(', ') || '—',
        packingMaterialsLabel: [...mg.packingNamesSet].join(', ') || '—',
        productsBreakdown: products,
        batchHistory: [...mg.batchHistoryMap.values()],
      };
    })
    .sort((a, b) => (b.goodQty - a.goodQty) || (b.totalCost - a.totalCost) || a.mouldCode.localeCompare(b.mouldCode))
    .map((m, idx) => ({ ...m, rank: idx + 1 }));

  // Finalize Bulk Summary List
  const bulkSummaryList = [...bulkGroupsMap.values()]
    .map((bg) => {
      const mixLtr = round2(bg.mixUsedMl / 1000);
      const convCost = round2(bg.labourCost + bg.ebCost + bg.overheadCost);
      const estProfit = round2(bg.saleExclGst - bg.totalCost);
      return {
        id: bg.id,
        bulkCode: bg.bulkCode,
        bulkName: bg.bulkName,
        uom: bg.uom,
        packSizeMl: bg.packSizeMl,
        batchesCount: bg.batchesSet.size,
        daysCount: bg.daysSet.size,
        productsCount: bg.productsSet.size,
        runsCount: bg.runsCount,
        mixUsedMl: bg.mixUsedMl,
        mixUsedLtr: mixLtr,
        wasteMl: bg.wasteMl,
        wastePct: bg.mixUsedMl > 0 ? round2((bg.wasteMl / bg.mixUsedMl) * 100) : 0,
        plannedQty: bg.plannedQty,
        goodQty: bg.goodQty,
        baseMixCost: bg.baseMixCost,
        storedBaseCost: bg.storedBaseCost,
        flavourCost: bg.flavourCost,
        packingQtyEntry: bg.packingQtyEntry,
        packingQtyBase: bg.packingQtyBase,
        packingCost: bg.packingCost,
        addedRmCost: bg.addedRmCost,
        labourCost: bg.labourCost,
        ebCost: bg.ebCost,
        overheadCost: bg.overheadCost,
        conversionCost: convCost,
        matExclTax: bg.matExclTax,
        matTax: bg.matTax,
        matWithTax: bg.matWithTax,
        totalExclTax: round2(bg.matExclTax + convCost),
        totalWithTax: round2(bg.matWithTax + convCost),
        totalCost: bg.totalCost,
        storedTotalCost: bg.storedTotalCost,
        avgUnitCost: bg.goodQty > 0 ? round2(bg.totalCost / bg.goodQty) : 0,
        costPerLiterMix: mixLtr > 0 ? round2(bg.totalCost / mixLtr) : 0,
        saleExclGst: bg.saleExclGst,
        saleTax: bg.saleTax,
        saleInclGst: bg.saleInclGst,
        estProfit,
        estMarginPct: bg.saleExclGst > 0 ? round2((estProfit / bg.saleExclGst) * 100) : 0,
        lotInitialQty: bg.lotInitialQty,
        lotRemainingQty: bg.lotRemainingQty,
        packingMaterialsLabel: [...bg.packingNamesSet].join(', ') || 'Direct / No Box',
      };
    })
    .sort((a, b) => (b.totalCost - a.totalCost) || (b.mixUsedMl - a.mixUsedMl))
    .map((b, idx) => ({ ...b, rank: idx + 1 }));

  const topBulkProducts = [...bulkProductMap.values()]
    .map(({ batchesSet, ...bp }) => ({
      ...bp,
      batchesCount: batchesSet.size,
      mixLtr: round2(bp.mixMl / 1000),
      unitCost: bp.goodQty > 0 ? round2(bp.totalCost / bp.goodQty) : 0,
      estProfit: round2(bp.saleExclGst - bp.totalCost),
      estMarginPct: bp.saleExclGst > 0 ? round2(((bp.saleExclGst - bp.totalCost) / bp.saleExclGst) * 100) : 0,
    }))
    .sort((a, b) => (b.goodQty - a.goodQty) || (b.totalCost - a.totalCost))
    .map((bp, idx) => ({ ...bp, rank: idx + 1 }));

  const bulkCategories = [...bulkCategoryMap.values()]
    .map(({ skusSet, ...bc }) => ({
      ...bc,
      skusCount: skusSet.size,
      mixLtr: round2(bc.mixMl / 1000),
      unitCost: bc.goodQty > 0 ? round2(bc.totalCost / bc.goodQty) : 0,
      estProfit: round2(bc.saleExclGst - bc.totalCost),
      estMarginPct: bc.saleExclGst > 0 ? round2(((bc.saleExclGst - bc.totalCost) / bc.saleExclGst) * 100) : 0,
    }))
    .sort((a, b) => b.totalCost - a.totalCost);

  // Stick & Packing Materials Master Audit
  const stickAndPackingMaterials = [...stickPackAggregateMap.values()]
    .map((sp) => ({
      id: sp.id,
      rmCode: sp.rmCode,
      rmName: sp.rmName,
      roleType: sp.roleType,
      rmCategory: sp.rmCategory,
      entryUom: sp.entryUom,
      baseUom: sp.baseUom,
      conversionFactor: sp.conversionFactor,
      entryQty: sp.entryQty,
      baseQty: sp.baseQty,
      outputQtyProduced: sp.outputQtyProduced,
      varianceQty: round4(sp.entryQty - sp.outputQtyProduced),
      runsCount: sp.runsCount,
      avgUnitRateEntry: sp.entryQty > 0 ? round4(sp.bookedCost / sp.entryQty) : 0,
      avgUnitRateBase: sp.baseQty > 0 ? round2(sp.bookedCost / sp.baseQty) : 0,
      exclTax: sp.exclTax,
      tax: sp.tax,
      withTax: sp.withTax,
      bookedCost: sp.bookedCost,
      formatsUsed: [...sp.formatsSet].join(', '),
      lotsUsed: [...sp.lotsSet].slice(0, 4).join(', '),
    }))
    .sort((a, b) => b.bookedCost - a.bookedCost);

  const stickPackFormatMatrix = [...stickPackByFormatMap.values()].sort((a, b) => b.bookedCost - a.bookedCost);

  // Roll up Mould vs Bulk comparison totals
  const mouldTotals = mouldSummaryRaw.reduce(
    (acc, m) => ({
      count: acc.count + (m.runsCount > 0 ? 1 : 0),
      masterCount: acc.masterCount + 1,
      runs: acc.runs + m.runsCount,
      trays: acc.trays + m.trays,
      mixMl: round2(acc.mixMl + m.mixUsedMl),
      wasteMl: round2(acc.wasteMl + m.wasteMl),
      goodQty: round4(acc.goodQty + m.goodQty),
      baseMixCost: round2(acc.baseMixCost + m.baseMixCost),
      flavourCost: round2(acc.flavourCost + m.flavourCost),
      stickQty: round4(acc.stickQty + m.stickQty),
      stickCost: round2(acc.stickCost + m.stickCost),
      packingQtyEntry: round4(acc.packingQtyEntry + m.packingQtyEntry),
      packingQtyBase: round4(acc.packingQtyBase + m.packingQtyBase),
      packingCost: round2(acc.packingCost + m.packingCost),
      labourCost: round2(acc.labourCost + m.labourCost),
      ebCost: round2(acc.ebCost + m.ebCost),
      overheadCost: round2(acc.overheadCost + m.overheadCost),
      matExclTax: round2(acc.matExclTax + m.matExclTax),
      matTax: round2(acc.matTax + m.matTax),
      matWithTax: round2(acc.matWithTax + m.matWithTax),
      totalCost: round2(acc.totalCost + m.totalCost),
      saleExclGst: round2(acc.saleExclGst + m.saleExclGst),
      saleTax: round2(acc.saleTax + m.saleTax),
      saleInclGst: round2(acc.saleInclGst + m.saleInclGst),
    }),
    {
      count: 0, masterCount: 0, runs: 0, trays: 0, mixMl: 0, wasteMl: 0, goodQty: 0,
      baseMixCost: 0, flavourCost: 0, stickQty: 0, stickCost: 0, packingQtyEntry: 0, packingQtyBase: 0, packingCost: 0,
      labourCost: 0, ebCost: 0, overheadCost: 0, matExclTax: 0, matTax: 0, matWithTax: 0,
      totalCost: 0, saleExclGst: 0, saleTax: 0, saleInclGst: 0,
    }
  );

  const bulkTotals = bulkSummaryList.reduce(
    (acc, b) => ({
      count: acc.count + 1,
      runs: acc.runs + b.runsCount,
      mixMl: round2(acc.mixMl + b.mixUsedMl),
      wasteMl: round2(acc.wasteMl + b.wasteMl),
      goodQty: round4(acc.goodQty + b.goodQty),
      baseMixCost: round2(acc.baseMixCost + b.baseMixCost),
      flavourCost: round2(acc.flavourCost + b.flavourCost),
      packingQtyEntry: round4(acc.packingQtyEntry + b.packingQtyEntry),
      packingQtyBase: round4(acc.packingQtyBase + b.packingQtyBase),
      packingCost: round2(acc.packingCost + b.packingCost),
      labourCost: round2(acc.labourCost + b.labourCost),
      ebCost: round2(acc.ebCost + b.ebCost),
      overheadCost: round2(acc.overheadCost + b.overheadCost),
      matExclTax: round2(acc.matExclTax + b.matExclTax),
      matTax: round2(acc.matTax + b.matTax),
      matWithTax: round2(acc.matWithTax + b.matWithTax),
      totalCost: round2(acc.totalCost + b.totalCost),
      saleExclGst: round2(acc.saleExclGst + b.saleExclGst),
      saleTax: round2(acc.saleTax + b.saleTax),
      saleInclGst: round2(acc.saleInclGst + b.saleInclGst),
    }),
    {
      count: 0, runs: 0, mixMl: 0, wasteMl: 0, goodQty: 0,
      baseMixCost: 0, flavourCost: 0, packingQtyEntry: 0, packingQtyBase: 0, packingCost: 0,
      labourCost: 0, ebCost: 0, overheadCost: 0, matExclTax: 0, matTax: 0, matWithTax: 0,
      totalCost: 0, saleExclGst: 0, saleTax: 0, saleInclGst: 0,
    }
  );

  const combinedCost = round2(mouldTotals.totalCost + bulkTotals.totalCost);
  const combinedMixLtr = round2((mouldTotals.mixMl + bulkTotals.mixMl) / 1000);
  const combinedStickCost = mouldTotals.stickCost;
  const combinedPackingCost = round2(mouldTotals.packingCost + bulkTotals.packingCost);
  const combinedStickAndPackCost = round2(combinedStickCost + combinedPackingCost);
  const combinedStickQty = mouldTotals.stickQty;
  const combinedPackingQtyEntry = round4(mouldTotals.packingQtyEntry + bulkTotals.packingQtyEntry);
  const combinedConvCost = round2(
    mouldTotals.labourCost + mouldTotals.ebCost + mouldTotals.overheadCost +
    bulkTotals.labourCost + bulkTotals.ebCost + bulkTotals.overheadCost
  );
  const combinedMatExclTax = round2(mouldTotals.matExclTax + bulkTotals.matExclTax);
  const combinedMatTax = round2(mouldTotals.matTax + bulkTotals.matTax);
  const combinedMatWithTax = round2(mouldTotals.matWithTax + bulkTotals.matWithTax);
  const combinedSaleExclGst = round2(mouldTotals.saleExclGst + bulkTotals.saleExclGst);
  const combinedSaleTax = round2(mouldTotals.saleTax + bulkTotals.saleTax);
  const combinedSaleInclGst = round2(mouldTotals.saleInclGst + bulkTotals.saleInclGst);
  const combinedEstProfit = round2(combinedSaleExclGst - combinedCost);

  // Build 8 Interactive Charts
  const charts = {
    topMouldsRanking: mouldSummaryRaw.map((m) => ({
      id: m.mouldCode,
      name: `${m.mouldCode} (${m.cavities}c)`,
      goodQty: m.goodQty,
      mixUsedLtr: m.mixUsedLtr,
      totalCost: m.totalCost,
      saleInclGst: m.saleInclGst,
      count: m.runsCount,
    })),
    mouldCostComposition: mouldSummaryRaw
      .filter((m) => m.runsCount > 0)
      .map((m) => ({
        id: m.mouldCode,
        name: m.mouldCode,
        baseMixCost: m.baseMixCost,
        flavourCost: m.flavourCost,
        stickCost: m.stickCost,
        packingCost: m.packingCost,
        labourCost: m.labourCost,
        totalCost: m.totalCost,
        count: m.runsCount,
      })),
    mouldVsBulkComparison: [
      {
        name: 'Mould Lines (Sticks / Kulfi)',
        runs: mouldTotals.runs,
        mixLtr: round2(mouldTotals.mixMl / 1000),
        baseMixCost: mouldTotals.baseMixCost,
        flavourCost: mouldTotals.flavourCost,
        stickAndPackCost: round2(mouldTotals.stickCost + mouldTotals.packingCost),
        labourAndEb: round2(mouldTotals.labourCost + mouldTotals.ebCost),
        totalCost: mouldTotals.totalCost,
        saleInclGst: mouldTotals.saleInclGst,
        count: mouldTotals.runs,
      },
      {
        name: 'Bulk Lines (Gallon / Direct L)',
        runs: bulkTotals.runs,
        mixLtr: round2(bulkTotals.mixMl / 1000),
        baseMixCost: bulkTotals.baseMixCost,
        flavourCost: bulkTotals.flavourCost,
        stickAndPackCost: bulkTotals.packingCost,
        labourAndEb: round2(bulkTotals.labourCost + bulkTotals.ebCost),
        totalCost: bulkTotals.totalCost,
        saleInclGst: bulkTotals.saleInclGst,
        count: bulkTotals.runs,
      },
    ],
    stickPackingChargesByFormat: [
      ...mouldSummaryRaw
        .filter((m) => m.runsCount > 0)
        .map((m) => ({
          name: m.mouldCode,
          stickCost: m.stickCost,
          packingCost: m.packingCost,
          totalCharge: m.stickAndPackingCost,
          count: m.runsCount,
        })),
      ...bulkSummaryList.map((b) => ({
        name: b.bulkCode,
        stickCost: 0,
        packingCost: b.packingCost,
        totalCharge: b.packingCost,
        count: b.runsCount,
      })),
    ],
    stickPackingQtyComparison: stickAndPackingMaterials.map((sp) => ({
      name: `${sp.rmCode} ${sp.rmName.slice(0, 14)}`,
      entryQty: sp.entryQty,
      outputQtyProduced: sp.outputQtyProduced,
      bookedCost: sp.bookedCost,
      count: sp.runsCount,
    })),
    topBulkProductsChart: topBulkProducts.slice(0, 12).map((bp) => ({
      name: `${bp.code} ${bp.name}`,
      goodQty: bp.goodQty,
      mixLtr: bp.mixLtr,
      totalCost: bp.totalCost,
      packingCost: bp.packingCost,
      saleInclGst: bp.saleInclGst,
      count: bp.runsCount,
    })),
    mouldUnitEconomics: mouldSummaryRaw
      .filter((m) => m.goodQty > 0)
      .map((m) => ({
        name: m.mouldCode,
        avgUnitCost: m.avgUnitCost,
        costPerLiterMix: m.costPerLiterMix,
        stickCostPerPc: m.stickCostPerPc,
        packingCostPerPc: m.packingCostPerPc,
        wastePct: m.wastePct,
        count: m.runsCount,
      })),
    bulkCategoryComparison: bulkCategories.map((bc) => ({
      name: bc.category,
      mixLtr: bc.mixLtr,
      totalCost: bc.totalCost,
      packingCost: bc.packingCost,
      saleInclGst: bc.saleInclGst,
      estProfit: bc.estProfit,
      count: bc.runsCount,
    })),
  };

  return {
    generatedAt: new Date().toISOString(),
    filterInfo: {
      preset,
      label: periodLabel,
      startDate: rangeStart.toISOString(),
      endDate: rangeEnd.toISOString(),
    },
    filterOptions: {
      mouldCodes: [...mouldGroupsMap.keys()],
      statuses: [...new Set((batchesRaw || []).map((b) => b.status).filter(Boolean))],
    },
    summary: {
      totalRuns: runRecords.length,
      batchesCount: activeBatches.length,
      combinedMixLtr,
      combinedCost,
      combinedExclTax: round2(combinedMatExclTax + combinedConvCost),
      combinedTax: combinedMatTax,
      combinedWithTax: round2(combinedMatWithTax + combinedConvCost),
      combinedConvCost,
      combinedSaleExclGst,
      combinedSaleTax,
      combinedSaleInclGst,
      combinedEstProfit,
      combinedMarginPct: combinedSaleExclGst > 0 ? round2((combinedEstProfit / combinedSaleExclGst) * 100) : 0,
      combinedStickQty,
      combinedStickCost,
      combinedPackingQtyEntry,
      combinedPackingCost,
      combinedStickAndPackCost,
      mouldTotals: {
        ...mouldTotals,
        mixLtr: round2(mouldTotals.mixMl / 1000),
        avgUnitCost: mouldTotals.goodQty > 0 ? round2(mouldTotals.totalCost / mouldTotals.goodQty) : 0,
        stickAndPackCost: round2(mouldTotals.stickCost + mouldTotals.packingCost),
        totalExclTax: round2(mouldTotals.matExclTax + mouldTotals.labourCost + mouldTotals.ebCost + mouldTotals.overheadCost),
        totalWithTax: round2(mouldTotals.matWithTax + mouldTotals.labourCost + mouldTotals.ebCost + mouldTotals.overheadCost),
      },
      bulkTotals: {
        ...bulkTotals,
        mixLtr: round2(bulkTotals.mixMl / 1000),
        avgUnitCost: bulkTotals.goodQty > 0 ? round2(bulkTotals.totalCost / bulkTotals.goodQty) : 0,
        totalExclTax: round2(bulkTotals.matExclTax + bulkTotals.labourCost + bulkTotals.ebCost + bulkTotals.overheadCost),
        totalWithTax: round2(bulkTotals.matWithTax + bulkTotals.labourCost + bulkTotals.ebCost + bulkTotals.overheadCost),
      },
    },
    mouldSummary: mouldSummaryRaw,
    bulkSummary: bulkSummaryList,
    topBulkProducts,
    bulkCategories,
    stickAndPackingMaterials,
    stickPackFormatMatrix,
    runs: runRecords,
    charts,
  };
}

module.exports = {
  buildMouldBulkReport,
  classifyAddedMaterialRole,
  resolveBulkContainerMeta,
};
