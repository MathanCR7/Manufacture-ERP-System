const {
  toMl,
  round2,
  isPackagingMaterial,
} = require('../../production/utils/productionCalculation');
const { resolveDateRange } = require('../../../utils/dateRangePresets');
const {
  resolveProductRmBaseQty,
  normalizeQtyToBaseUom,
} = require('../../../utils/rmUomNormalize');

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

/**
 * Convert weight/volume quantity into canonical kg / Ltr so Milk Raw (Ltr/kg = 100%)
 * aligns cleanly with kg, gm, Ltr, and ml ingredients.
 */
function toCanonicalKgOrLtr(qty, uom) {
  const n = toNum(qty, NaN);
  if (!Number.isFinite(n)) return null;
  const norm = String(uom || 'kg').trim().toLowerCase();
  if (['kg', 'kgs', 'kilo', 'kilogram', 'kilograms', 'l', 'ltr', 'liter', 'litre', 'liters', 'litres'].includes(norm)) {
    return n;
  }
  if (['g', 'gm', 'gms', 'grm', 'grms', 'gram', 'grams', 'ml', 'milliliter', 'millilitre', 'milliliters', 'millilitres'].includes(norm)) {
    return n / 1000;
  }
  return null;
}

function isMilkRawItem(item = {}) {
  const code = String(item.rmCode || item.rawMaterialCode || item.code || '').trim().toUpperCase();
  const name = String(item.rmName || item.rawMaterialName || item.name || '').trim().toLowerCase();
  if (code === 'RM-00001') return true;
  if (/\bmilk\s*raw\b/i.test(name) || name === 'milk') return true;
  return /\bmilk\b/i.test(name) && !/(powder|smp|condensed|choco|essence|flavour)/i.test(name);
}

/**
 * Compute Milk Raw = 100% formulation percentages for a batch's base recipe rows.
 */
function computeBatchFormulationPercentages(rows = []) {
  const milkBase = rows.reduce((sum, r) => {
    if (!isMilkRawItem(r)) return sum;
    const c = toCanonicalKgOrLtr(r.takenQty ?? r.requiredQty, r.uom);
    return sum + (c && c > 0 ? c : 0);
  }, 0);

  return rows.map((r) => {
    const c = toCanonicalKgOrLtr(r.takenQty ?? r.requiredQty, r.uom);
    const pct = milkBase > 0 && c !== null ? roundN((c / milkBase) * 100, 3) : null;
    return {
      ...r,
      milkRawBaseQty: milkBase > 0 ? round4(milkBase) : null,
      formulationPct: pct,
      formulationLabel: pct !== null ? `${pct.toFixed(3)}%` : '—',
    };
  });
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

function resolveLineTaxBreakdown(qty, unitRate, lineCost, taxRef, conversionFactor = 1) {
  const booked = round2(lineCost);
  const gstPct = toNum(taxRef?.gstPct, 0);
  if (gstPct <= 0 || !taxRef) {
    return { gstPct: 0, exclTax: booked, tax: 0, withTax: booked, taxMode: 'NO_GST' };
  }
  const factor = toNum(conversionFactor, 1) > 0 ? toNum(conversionFactor, 1) : 1;
  const effRateBase = toNum(unitRate) * factor;
  const refExcl = toNum(taxRef.rateWithoutTax);
  const refIncl = toNum(taxRef.rateWithTax);

  // Determine whether stored unitRate was entered excluding GST or already GST-inclusive
  const diffExcl = Math.min(Math.abs(toNum(unitRate) - refExcl), Math.abs(effRateBase - refExcl));
  const diffIncl = Math.min(Math.abs(toNum(unitRate) - refIncl), Math.abs(effRateBase - refIncl));
  const isBookedExcl = refIncl > refExcl + 0.05 && diffExcl < diffIncl;

  if (isBookedExcl) {
    const tax = round2((booked * gstPct) / 100);
    return { gstPct, exclTax: booked, tax, withTax: round2(booked + tax), taxMode: 'EXCL_GST' };
  }
  const exclTax = round2(booked / (1 + gstPct / 100));
  const tax = round2(Math.max(0, booked - exclTax));
  return { gstPct, exclTax, tax, withTax: booked, taxMode: 'INCL_GST' };
}

function safeStageDurationMinutes(stages = []) {
  if (!Array.isArray(stages)) return 0;
  return stages.reduce((sum, st) => {
    const hrs = toNum(st?.durationHours);
    const mins = toNum(st?.durationMinutes);
    return sum + Math.max(0, Math.round(hrs * 60 + mins));
  }, 0);
}

function formatDurationHM(totalMin) {
  const m = Math.max(0, Math.round(toNum(totalMin)));
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

function parseStaffName(userObj) {
  if (!userObj) return '';
  if (typeof userObj === 'string') return userObj.replace(/\s*\([^)]*\)/g, '').trim();
  const raw = userObj.name || userObj.fullName || userObj.userName || userObj.username || '';
  return String(raw).replace(/\s*\([^)]*\)/g, '').trim();
}

async function safeRawQuery(label, promise, fallback = []) {
  try {
    return await promise;
  } catch (err) {
    console.warn(`[ProductionBatchesAudit] Query "${label}" skipped: ${err.message}`);
    return fallback;
  }
}

/**
 * Builds the comprehensive Production Batches Audit & Behavior payload for `/reports/production-batches`.
 * Aggregates ALL production batches, multi-day runs, SKU outputs, base formulations (Milk Raw 100%),
 * evaporation/mix behavior, unique & lot-level RM traceability, mould utilization, staff hours,
 * stage cycle durations, finished stock lots, tax attribution (Excl/GST/Incl), and 10 comparison charts.
 */
async function buildProductionBatchesAuditReport(prisma, queryParams = {}) {
  const rawPreset = String(queryParams.datePreset || 'all').toLowerCase().trim() || 'all';
  const { startDate: rangeStart, endDate: rangeEnd, preset, label: periodLabel } = resolveDateRange(
    rawPreset,
    queryParams.startDate,
    queryParams.endDate
  );
  const statusFilter = queryParams.status && queryParams.status !== 'All' ? String(queryParams.status).trim() : null;
  const typeFilter = queryParams.productionType && queryParams.productionType !== 'All'
    ? String(queryParams.productionType).trim().toUpperCase()
    : null;
  const baseFilter = queryParams.baseName && queryParams.baseName !== 'All' ? String(queryParams.baseName).trim() : null;
  const qcFilter = queryParams.qcStatus && queryParams.qcStatus !== 'All' ? String(queryParams.qcStatus).trim().toUpperCase() : null;

  const [
    batchesAllRaw,
    daysRaw,
    outputsRaw,
    rmLinesRaw,
    legacyAllocsRaw,
    legacyUsagesRaw,
    mergesRaw,
    stockLotsRaw,
    mouldsRaw,
    basesRaw,
    posRaw,
    rawMaterialsRaw,
  ] = await Promise.all([
    safeRawQuery(
      'batches',
      prisma.$queryRawUnsafe(`
        SELECT
          pb.id, pb.reference_no, pb.batch_no, pb.production_type, pb.status, pb.qc_status,
          pb.start_date, pb.complete_date, pb.created_at, pb.updated_at, pb.deleted_at,
          pb.is_finalized, pb.active_day_no, pb.completed_days_count, pb.short_batch_code,
          pb.product_id, p.code AS product_code, p.name AS product_name,
          pb.base_id, bm.name AS base_name, bm.code AS base_code,
          pb.template_id, pt.name AS template_name,
          pb.order_id, co.doc_no AS order_doc_no, co.type AS order_type,
          pb.quantity::float, pb.good_quantity::float, pb.rejected_quantity::float, pb.scrap_quantity::float,
          pb.actual_output::float, pb.sub_total::float, pb.grand_total::float, pb.total_cost::float,
          pb.cost_per_unit::float, pb.yield_percentage::float,
          pb.labour_total_cost::float, pb.labour_count, pb.labour_staff_details,
          pb.eb_start_reading::float, pb.eb_end_reading::float, pb.eb_units_kwh::float,
          pb.eb_rate_per_unit::float, pb.eb_total_cost::float,
          pb.overhead_amt::float, pb.wastage_amt::float,
          pb.merged_pre_evap_ml::float, pb.evaporation_rate_pct::float, pb.evaporation_loss_ml::float,
          pb.net_post_evap_mix_ml::float, pb.remaining_mix_balance_ml::float,
          pb.shift, pb.machine_line, pb.started_at, pb.started_by, pb.completed_at, pb.completed_by,
          pb.expiry_date, pb.expiry_days, pb.pause_history, pb.timeline_stages,
          u.name AS creator_name
        FROM production_batches pb
        LEFT JOIN products p ON p.id = pb.product_id
        LEFT JOIN base_master bm ON bm.id = pb.base_id
        LEFT JOIN production_templates pt ON pt.id = pb.template_id
        LEFT JOIN customer_orders co ON co.id = pb.order_id
        LEFT JOIN "User" u ON u.id = pb.created_by
        ORDER BY COALESCE(pb.start_date, pb.created_at) DESC, pb.created_at DESC;
      `)
    ),
    safeRawQuery(
      'days',
      prisma.$queryRawUnsafe(`
        SELECT
          d.id, d.batch_id, d.day_no, d.day_label, d.production_date, d.day_batch_code,
          d.status, d.qc_status, d.lab_test_required, d.pushed_to_sales,
          d.opening_mix_ml::float, d.allocated_mix_ml::float, d.waste_ml::float, d.remaining_mix_ml::float,
          d.total_output_qty::float, d.total_rejected_qty::float,
          d.eb_start_reading::float, d.eb_end_reading::float, d.eb_units_kwh::float,
          d.eb_rate_per_unit::float, d.eb_total_cost::float,
          d.labour_total_cost::float, d.overhead_amt::float,
          d.base_rm_cost::float, d.product_rm_cost::float, d.day_grand_total::float,
          d.assigned_users, d.timeline_stages, d.notes, d.started_by, d.completed_by,
          d.paused_at, d.completed_at, d.created_at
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
          COALESCE(p.sale_price, 0)::float AS sale_price,
          COALESCE(p.cgst, 0)::float AS cgst, COALESCE(p.sgst, 0)::float AS sgst, COALESCE(p.igst, 0)::float AS igst,
          o.product_batch_no, o.product_serial_no,
          o.use_mould, o.mould_id, m.mould_code, m.mould_name,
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
          l.available_qty::float, l.required_qty::float, l.taken_qty::float,
          l.evaporates, l.merged, l.unit_rate::float, l.total_cost::float,
          rm.code AS rm_code, rm.name AS rm_name,
          rm."ratePerUnit"::float AS master_rate,
          rm."conversionFactor"::float AS conversion_factor,
          ib."batchNumber" AS lot_batch_no, ib."expiryDate" AS lot_expiry_date,
          po."referenceNo" AS po_ref
        FROM production_batch_rm_line l
        LEFT JOIN "RawMaterial" rm ON rm.id = l.raw_material_id
        LEFT JOIN "InventoryBatch" ib ON ib.id = l.lot_id
        LEFT JOIN "RawMaterialPO" po ON po.id = ib."poId"
        ORDER BY l.batch_id, rm.code ASC;
      `)
    ),
    safeRawQuery(
      'legacyAllocs',
      prisma.$queryRawUnsafe(`
        SELECT a.batch_id, a.usage_id, a.lot_number, a.allocated_qty::float,
               a.unit_rate::float, a.allocated_amount::float, a.uom, a.po_number, a.grn_number
        FROM production_batch_allocations a;
      `)
    ),
    safeRawQuery(
      'legacyUsages',
      prisma.$queryRawUnsafe(`
        SELECT u.id, u.batch_id, u.rm_id, rm.code AS rm_code, rm.name AS rm_name,
               u.required_qty::float, u.actual_used_qty::float,
               u.unit_cost::float, u.total_cost::float, u.selected_uom, u.internal_batch_no, u.expiry_date
        FROM production_batch_rm_usage u
        LEFT JOIN "RawMaterial" rm ON rm.id = u.rm_id;
      `)
    ),
    safeRawQuery(
      'merges',
      prisma.$queryRawUnsafe(`
        SELECT batch_id, merge_stage, merged_total_ml::float, evaporation_pct::float,
               evaporation_applied, evaporated_ml::float, mix_after_evap_ml::float, locked
        FROM production_batch_merge;
      `)
    ),
    safeRawQuery(
      'stockLots',
      prisma.$queryRawUnsafe(`
        SELECT l.id, l.product_id, p.code AS product_code, p.name AS product_name,
               c.name AS category_name, l.batch_id, pb.reference_no AS prod_no,
               l.day_output_id, l.day_no, l.product_batch_no, l.product_serial_no,
               l.initial_qty::float, l.remaining_qty::float, l.unit_cost::float,
               l.qc_status, l.is_sellable, l.mfg_date, l.expiry_date, l.created_at
        FROM finished_product_stock_lots l
        LEFT JOIN products p ON p.id = l.product_id
        LEFT JOIN "ProductCategory" c ON c.id = p.category_id
        LEFT JOIN production_batches pb ON pb.id = l.batch_id
        WHERE pb.id IS NULL OR pb.deleted_at IS NULL
        ORDER BY l.created_at DESC;
      `)
    ),
    safeRawQuery(
      'moulds',
      prisma.$queryRawUnsafe(`
        SELECT id, mould_code, mould_name, mould_category, capacity_ml::float, cavity_count, total_nominal_capacity_ml::float, status
        FROM production_moulds
        ORDER BY mould_code ASC;
      `)
    ),
    safeRawQuery(
      'bases',
      prisma.$queryRawUnsafe(`SELECT id, name, code FROM base_master ORDER BY name ASC;`)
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
  const mergeByBatch = new Map((mergesRaw || []).map((m) => [m.batch_id, m]));

  const deletedBatchesCount = (batchesAllRaw || []).filter((b) => Boolean(b.deleted_at)).length;
  const activeBatchesAll = (batchesAllRaw || []).filter((b) => !b.deleted_at);

  // Filter option lists derived across all active batches before applying page filters
  const filterOptions = {
    statuses: [...new Set(activeBatchesAll.map((b) => b.status).filter(Boolean))],
    productionTypes: [...new Set(activeBatchesAll.map((b) => String(b.production_type || 'STANDARD').toUpperCase()))],
    baseNames: [...new Set(activeBatchesAll.map((b) => b.base_name || b.template_name).filter(Boolean))],
    qcStatuses: [...new Set(activeBatchesAll.map((b) => b.qc_status || 'EXEMPT').filter(Boolean))],
  };

  // Apply date / status / type / base / qc filters
  const filteredRawBatches = activeBatchesAll.filter((b) => {
    const dt = new Date(b.start_date || b.created_at);
    if (preset !== 'all' && (dt < rangeStart || dt > rangeEnd)) return false;
    if (statusFilter && String(b.status || '').toLowerCase() !== statusFilter.toLowerCase()) return false;
    if (typeFilter && String(b.production_type || 'STANDARD').toUpperCase() !== typeFilter) return false;
    if (baseFilter && String(b.base_name || b.template_name || '').toLowerCase() !== baseFilter.toLowerCase()) return false;
    if (qcFilter && String(b.qc_status || 'EXEMPT').toUpperCase() !== qcFilter) return false;
    return true;
  });

  const activeBatchIds = new Set(filteredRawBatches.map((b) => b.id));
  const batchById = new Map(filteredRawBatches.map((b) => [b.id, b]));

  // Map days, outputs, rm lines, and stock lots by batch
  const daysByBatch = new Map();
  for (const d of daysRaw || []) {
    if (!activeBatchIds.has(d.batch_id)) continue;
    if (!daysByBatch.has(d.batch_id)) daysByBatch.set(d.batch_id, []);
    daysByBatch.get(d.batch_id).push(d);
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

  const lotsByDayOutputId = new Map();
  const lotsByBatchProdLot = new Map();
  const filteredLots = [];
  for (const lot of stockLotsRaw || []) {
    if (lot.batch_id && !activeBatchIds.has(lot.batch_id)) continue;
    const initQty = round4(lot.initial_qty);
    const remQty = round4(lot.remaining_qty);
    const dispatchedQty = round4(Math.max(0, initQty - remQty));
    const uCost = round2(lot.unit_cost);
    const enrichedLot = {
      id: lot.id,
      batchId: lot.batch_id,
      prodNo: lot.prod_no || '—',
      dayNo: toNum(lot.day_no, 1),
      productId: lot.product_id,
      code: lot.product_code || '—',
      name: lot.product_name || 'Finished Product',
      category: lot.category_name || 'General',
      productBatchNo: lot.product_batch_no || '—',
      productSerialNo: lot.product_serial_no || '—',
      initialQty: initQty,
      remainingQty: remQty,
      dispatchedQty,
      sellThroughPct: initQty > 0 ? round2((dispatchedQty / initQty) * 100) : 0,
      unitCost: uCost,
      initialCostValue: round2(initQty * uCost),
      remainingCostValue: round2(remQty * uCost),
      qcStatus: lot.qc_status || 'EXEMPT',
      isSellable: Boolean(lot.is_sellable),
      mfgDate: toIsoDate(lot.mfg_date),
      expiryDate: toIsoDate(lot.expiry_date),
      createdAt: toIsoDate(lot.created_at),
    };
    filteredLots.push(enrichedLot);
    if (lot.day_output_id) lotsByDayOutputId.set(lot.day_output_id, enrichedLot);
    if (lot.batch_id && lot.product_id && lot.product_batch_no) {
      lotsByBatchProdLot.set(`${lot.batch_id}::${lot.product_id}::${lot.product_batch_no}`, enrichedLot);
    }
  }

  const rmLinesByBatch = new Map();
  for (const rl of rmLinesRaw || []) {
    if (!activeBatchIds.has(rl.batch_id)) continue;
    if (!rmLinesByBatch.has(rl.batch_id)) rmLinesByBatch.set(rl.batch_id, []);
    rmLinesByBatch.get(rl.batch_id).push(rl);
  }

  const legacyAllocsByUsage = new Map();
  for (const la of legacyAllocsRaw || []) {
    if (!legacyAllocsByUsage.has(la.usage_id)) legacyAllocsByUsage.set(la.usage_id, []);
    legacyAllocsByUsage.get(la.usage_id).push(la);
  }

  // Collections assembled across all batches
  const batchRecords = [];
  const dayRecords = [];
  const outputRecords = [];
  const baseFormulationRecords = [];
  const rmAllocationRecords = [];
  const uniqueRmMap = new Map();
  const mouldStatsMap = new Map();
  const baseRecipeMap = new Map();
  const staffMap = new Map();
  const stageStatsMap = new Map();

  // Accumulate unique RM helper
  const accumulateUniqueRm = ({
    rmId,
    rmCode,
    rmName,
    category,
    role,
    uom,
    consumedQty,
    liquidMl,
    exclTax,
    tax,
    withTax,
    batchRef,
    lotNo,
    outputKey,
  }) => {
    const key = rmId || `${rmCode}::${rmName}`;
    if (!uniqueRmMap.has(key)) {
      uniqueRmMap.set(key, {
        id: key,
        rmId: rmId || null,
        code: rmCode || 'RM',
        name: rmName || 'Raw Material',
        category: category || 'General',
        role: role || 'Base Mix',
        rolesSet: new Set([role || 'Base Mix']),
        uom: normalizeUomLabel(uom, 'unit'),
        consumedQty: 0,
        liquidMl: 0,
        exclTax: 0,
        tax: 0,
        withTax: 0,
        batchesSet: new Set(),
        lotsSet: new Set(),
        outputsSet: new Set(),
        usagesCount: 0,
      });
    }
    const entry = uniqueRmMap.get(key);
    entry.rolesSet.add(role || 'Base Mix');
    entry.consumedQty = round4(entry.consumedQty + toNum(consumedQty));
    entry.liquidMl = round2(entry.liquidMl + toNum(liquidMl));
    entry.exclTax = round2(entry.exclTax + toNum(exclTax));
    entry.tax = round2(entry.tax + toNum(tax));
    entry.withTax = round2(entry.withTax + toNum(withTax));
    if (batchRef) entry.batchesSet.add(batchRef);
    if (lotNo && lotNo !== '—') entry.lotsSet.add(lotNo);
    if (outputKey) entry.outputsSet.add(outputKey);
    entry.usagesCount += 1;
  };

  for (const pb of filteredRawBatches) {
    const mergeInfo = mergeByBatch.get(pb.id);
    const bDays = daysByBatch.get(pb.id) || [];
    const bOuts = outputsByBatch.get(pb.id) || [];
    const bRmLinesRaw = rmLinesByBatch.get(pb.id) || [];
    const refNo = pb.reference_no || pb.batch_no || 'PROD';
    const baseName = pb.base_name || pb.template_name || 'Standard Formulation';

    // Base RM lines with tax resolution + Milk Raw 100% formulation %
    const preFormulatedRmLines = bRmLinesRaw.map((rl) => {
      const taken = round4(rl.taken_qty || rl.required_qty);
      const rate = toNum(rl.unit_rate || rl.master_rate);
      const lineCost = round2(toNum(rl.total_cost) > 0 ? rl.total_cost : taken * rate);
      const uom = normalizeUomLabel(rl.uom, 'kg');
      const density = toNum(rl.density, 1) > 0 ? toNum(rl.density, 1) : 1;
      let liquidMl = 0;
      try {
        liquidMl = round2(toMl(taken, uom, density));
      } catch (_) {}

      const rmMaster = rmMasterMap.get(rl.raw_material_id);
      const baseUom = normalizeUomLabel(rmMaster?.unitId || uom, 'kg');
      const baseQty = round4(normalizeQtyToBaseUom(taken, uom, rmMaster || { unitId: baseUom }));
      const poKey = rl.po_ref && rl.raw_material_id ? `${rl.po_ref}::${String(rl.raw_material_id).toUpperCase()}` : null;
      const taxRef =
        (poKey && byPoRefRm.get(poKey)) ||
        byRmKey.get(String(rl.raw_material_id || '').toUpperCase()) ||
        byRmKey.get(String(rl.rm_code || '').toUpperCase()) ||
        byRmKey.get(String(rl.rm_name || '').toUpperCase()) ||
        null;

      const taxSplit = resolveLineTaxBreakdown(taken, rate, lineCost, taxRef, rl.conversion_factor || 1);

      return {
        id: rl.id,
        batchId: pb.id,
        referenceNo: refNo,
        baseName,
        rmId: rl.raw_material_id,
        rmCode: rl.rm_code || 'RM',
        rmName: rl.rm_name || 'Ingredient',
        category: rl.rm_category || rmMaster?.category?.name || 'Pre Mix Ingredients',
        uom,
        baseUom,
        baseQty,
        requiredQty: round4(rl.required_qty),
        takenQty: taken,
        unitRate: round4(rate),
        totalCost: lineCost,
        gstPct: taxSplit.gstPct,
        exclTax: taxSplit.exclTax,
        tax: taxSplit.tax,
        withTax: taxSplit.withTax,
        taxMode: taxSplit.taxMode,
        evaporates: Boolean(rl.evaporates),
        merged: Boolean(rl.merged),
        liquidMl,
        lotBatchNo: rl.lot_batch_no || 'BATCH-BASE',
        expiryDate: toIsoDate(rl.lot_expiry_date),
        poRef: rl.po_ref || 'Master / Lot',
      };
    });

    const formulatedBaseLines = computeBatchFormulationPercentages(preFormulatedRmLines);
    for (const fbl of formulatedBaseLines) {
      baseFormulationRecords.push(fbl);
      rmAllocationRecords.push({
        id: `base-${fbl.id}`,
        batchId: pb.id,
        referenceNo: refNo,
        dayNo: 0,
        dayLabel: 'Base Prep',
        productionDate: toIsoDate(pb.start_date || pb.created_at),
        usedFor: `${baseName} (Tank Formulation)`,
        productCode: pb.base_code || 'BASE',
        productCategory: 'Base Formulation',
        role: 'Base Mix Formulation',
        rmId: fbl.rmId,
        code: fbl.rmCode,
        name: fbl.rmName,
        category: fbl.category,
        uom: fbl.uom,
        qty: fbl.takenQty,
        liquidMl: fbl.liquidMl,
        formulationPct: fbl.formulationPct,
        formulationLabel: fbl.formulationLabel,
        lotNumber: fbl.lotBatchNo,
        expiryDate: fbl.expiryDate,
        poRef: fbl.poRef,
        unitRate: fbl.unitRate,
        gstPct: fbl.gstPct,
        exclTax: fbl.exclTax,
        tax: fbl.tax,
        withTax: fbl.withTax,
        totalCost: fbl.totalCost,
      });

      accumulateUniqueRm({
        rmId: fbl.rmId,
        rmCode: fbl.rmCode,
        rmName: fbl.rmName,
        category: fbl.category,
        role: 'Base Mix Formulation',
        uom: fbl.baseUom || fbl.uom,
        consumedQty: fbl.baseQty ?? fbl.takenQty,
        liquidMl: fbl.liquidMl,
        exclTax: fbl.exclTax,
        tax: fbl.tax,
        withTax: fbl.withTax,
        batchRef: refNo,
        lotNo: fbl.lotBatchNo,
        outputKey: `base-${pb.id}`,
      });
    }

    // Mix & Evaporation math
    const preEvapMl = round2(mergeInfo?.merged_total_ml || pb.merged_pre_evap_ml || formulatedBaseLines.reduce((s, r) => s + r.liquidMl, 0));
    const evapLossMl = round2(mergeInfo?.evaporated_ml ?? pb.evaporation_loss_ml ?? 0);
    const evapRatePct = round2(
      mergeInfo?.evaporation_pct ?? pb.evaporation_rate_pct ?? (preEvapMl > 0 ? (evapLossMl / preEvapMl) * 100 : 0)
    );
    const postEvapMixMl = round2(mergeInfo?.mix_after_evap_ml || pb.net_post_evap_mix_ml || Math.max(0, preEvapMl - evapLossMl));

    const headerBaseCost = round2(formulatedBaseLines.reduce((s, r) => s + r.totalCost, 0));
    const baseExclTax = round2(formulatedBaseLines.reduce((s, r) => s + r.exclTax, 0));
    const baseTaxAmt = round2(formulatedBaseLines.reduce((s, r) => s + r.tax, 0));
    const baseWithTax = round2(formulatedBaseLines.reduce((s, r) => s + r.withTax, 0));

    const preEvapRatePerMl = preEvapMl > 0 ? roundN(headerBaseCost / preEvapMl, 6) : 0;
    const postEvapRatePerMl = postEvapMixMl > 0 ? roundN(headerBaseCost / postEvapMixMl, 6) : 0;
    const absorbedEvapValue = preEvapMl > 0 ? round2(headerBaseCost * (evapLossMl / preEvapMl)) : 0;

    // Added RMs & Outputs processing (split Flavour/Inclusion vs Packaging/Stick)
    let batchAddedRmCost = 0;
    let batchFlavoursCost = 0;
    let batchPackagingCost = 0;
    let batchAddedExclTax = 0;
    let batchAddedTaxAmt = 0;
    let batchAddedWithTax = 0;
    let batchOutputsPlanned = 0;
    let batchOutputsActual = 0;
    let batchOutputsReject = 0;
    let batchAllocatedMl = 0;
    let batchOutputWasteMl = 0;
    let batchSaleExclGst = 0;
    let batchSaleTaxAmt = 0;
    let batchSaleInclGst = 0;
    let batchAddedRmCount = 0;

    for (const o of bOuts) {
      const prodMeta = o.product_code || 'SKU';
      const catName = o.category_name || 'General';
      const uom = normalizeUomLabel(o.uom_label, 'pcs');
      const plannedQty = round4(o.theoretical_qty || o.actual_yield);
      const actualYield = round4(o.actual_yield);
      const rejectQty = round4(o.reject_output);
      const allocMl = round2(o.allocated_base_ml);
      const wasteMl = round2(o.waste_ml);
      const yieldEffPct = plannedQty > 0 ? round2((actualYield / plannedQty) * 100) : (actualYield > 0 ? 100 : 0);

      batchOutputsPlanned = round4(batchOutputsPlanned + plannedQty);
      batchOutputsActual = round4(batchOutputsActual + actualYield);
      batchOutputsReject = round4(batchOutputsReject + rejectQty);
      batchAllocatedMl = round2(batchAllocatedMl + allocMl);
      batchOutputWasteMl = round2(batchOutputWasteMl + wasteMl);

      const salePrice = round2(o.sale_price);
      const prodGstPct = toNum(o.cgst) + toNum(o.sgst) || toNum(o.igst) || 5;
      const saleExcl = round2(actualYield * salePrice);
      const saleTax = round2((saleExcl * prodGstPct) / 100);
      const saleIncl = round2(saleExcl + saleTax);
      batchSaleExclGst = round2(batchSaleExclGst + saleExcl);
      batchSaleTaxAmt = round2(batchSaleTaxAmt + saleTax);
      batchSaleInclGst = round2(batchSaleInclGst + saleIncl);

      const prms = Array.isArray(o.product_rms) ? o.product_rms : [];
      let outFlavourCost = 0;
      let outPackagingCost = 0;

      for (let pIdx = 0; pIdx < prms.length; pIdx++) {
        const prm = prms[pIdx] || {};
        batchAddedRmCount += 1;
        const rmId = prm.rawMaterialId || prm.rmId || null;
        const rmMaster = rmId ? rmMasterMap.get(rmId) : null;
        const rmCode = prm.rawMaterialCode || prm.rmCode || rmMaster?.code || 'RM-ADD';
        const rmName = prm.rawMaterialName || prm.rmName || rmMaster?.name || 'Added Ingredient';
        const rmCat = prm.category || rmMaster?.category?.name || 'Added Materials';
        const takenQty = round4(prm.takenQty ?? prm.qty ?? prm.quantity ?? 0);
        const rmUom = normalizeUomLabel(prm.uom || rmMaster?.unitId, 'unit');
        const masterBaseUom = normalizeUomLabel(rmMaster?.unitId || prm.primaryUom || rmUom, 'unit');
        const normBaseQty = round4(resolveProductRmBaseQty(prm, rmMaster || {
          unitId: masterBaseUom,
          alternateUom: prm.alternateUom,
          conversionFactor: prm.conversionFactor,
        }));
        const unitRate = toNum(prm.unitRate ?? prm.rate ?? 0);
        const lineCost = round2(toNum(prm.totalCost) > 0 ? prm.totalCost : takenQty * unitRate);

        const isPack = Boolean(
          prm.isPackaging ||
          prm.category === 'Packing Items' ||
          /packing|pack|stick|roll|box|carton|label|wrapper|cup/i.test(`${rmCat} ${rmName}`) ||
          isPackagingMaterial(rmName)
        );
        const role = isPack ? 'Packaging / Stick' : 'Added Flavour & Mix-In';

        if (isPack) outPackagingCost = round2(outPackagingCost + lineCost);
        else outFlavourCost = round2(outFlavourCost + lineCost);

        const firstBatchLot = Array.isArray(prm.allocatedBatches) && prm.allocatedBatches[0] ? prm.allocatedBatches[0] : null;
        const lotNo = firstBatchLot?.lotNumber || prm.lotBatchNo || 'BATCH-DIRECT';
        const poRef = firstBatchLot?.poNumber || null;
        const expiryDate = toIsoDate(firstBatchLot?.expiryDate || prm.expiryDate);

        const poKey = poRef && rmId ? `${poRef}::${String(rmId).toUpperCase()}` : null;
        const taxRef =
          (poKey && byPoRefRm.get(poKey)) ||
          byRmKey.get(String(rmId || '').toUpperCase()) ||
          byRmKey.get(String(rmCode).toUpperCase()) ||
          byRmKey.get(String(rmName).toUpperCase()) ||
          (toNum(prm.taxPercent) > 0 ? { gstPct: toNum(prm.taxPercent), rateWithoutTax: unitRate, rateWithTax: unitRate * (1 + toNum(prm.taxPercent) / 100) } : null);

        const convFactor = toNum(prm.conversionFactor || rmMaster?.conversionFactor || 1);
        const taxSplit = resolveLineTaxBreakdown(takenQty, unitRate, lineCost, taxRef, convFactor);

        batchAddedRmCost = round2(batchAddedRmCost + lineCost);
        if (isPack) batchPackagingCost = round2(batchPackagingCost + lineCost);
        else batchFlavoursCost = round2(batchFlavoursCost + lineCost);
        batchAddedExclTax = round2(batchAddedExclTax + taxSplit.exclTax);
        batchAddedTaxAmt = round2(batchAddedTaxAmt + taxSplit.tax);
        batchAddedWithTax = round2(batchAddedWithTax + taxSplit.withTax);

        let liqMl = 0;
        if (!isPack && prm.addToMix !== false) {
          try {
            liqMl = round2(toMl(takenQty, rmUom, toNum(prm.density, 1) || 1));
          } catch (_) {}
        }

        rmAllocationRecords.push({
          id: `add-${o.id}-${pIdx}`,
          batchId: pb.id,
          referenceNo: refNo,
          dayNo: toNum(o.day_no, 1),
          dayLabel: `Day ${toNum(o.day_no, 1)}`,
          productionDate: toIsoDate(o.day_production_date || o.created_at),
          usedFor: `${prodMeta} · ${o.product_name}`,
          productCode: prodMeta,
          productCategory: catName,
          role,
          rmId,
          code: rmCode,
          name: rmName,
          category: rmCat,
          uom: rmUom,
          qty: takenQty,
          liquidMl: liqMl,
          formulationPct: null,
          formulationLabel: isPack ? 'Packing' : (liqMl > 0 ? `+${round2(liqMl)} ml` : '—'),
          lotNumber: lotNo,
          expiryDate,
          poRef: poRef || 'Direct / Lot',
          unitRate: round4(unitRate),
          gstPct: taxSplit.gstPct,
          exclTax: taxSplit.exclTax,
          tax: taxSplit.tax,
          withTax: taxSplit.withTax,
          totalCost: lineCost,
        });

        accumulateUniqueRm({
          rmId,
          rmCode,
          rmName,
          category: rmCat,
          role,
          uom: masterBaseUom,
          consumedQty: normBaseQty > 0 ? normBaseQty : takenQty,
          liquidMl: liqMl,
          exclTax: taxSplit.exclTax,
          tax: taxSplit.tax,
          withTax: taxSplit.withTax,
          batchRef: refNo,
          lotNo,
          outputKey: o.id,
        });
      }

      const outBaseCost = round2(o.base_rm_cost);
      const outProdRmCost = round2(o.product_rm_cost || (outFlavourCost + outPackagingCost));
      const outLabourCost = round2(o.allocated_labour_cost);
      const outEbCost = round2(o.allocated_eb_cost);
      const outTotalCost = round2(o.total_cost || (outBaseCost + outProdRmCost + outLabourCost + outEbCost));
      const outUnitCost = actualYield > 0 ? round2(o.unit_cost || (outTotalCost / actualYield)) : round2(o.unit_cost);
      const matchedLot = lotsByDayOutputId.get(o.id) || (o.product_batch_no ? lotsByBatchProdLot.get(`${pb.id}::${o.product_id}::${o.product_batch_no}`) : null);

      const mouldKey = o.use_mould && o.mould_code ? o.mould_code : 'DIRECT-POUR';
      const mouldLabel = o.use_mould && o.mould_code
        ? `${o.mould_code}${o.mould_name ? ` · ${o.mould_name}` : ''}`
        : 'Direct Gallon / Bulk Pour';

      if (!mouldStatsMap.has(mouldKey)) {
        const masterMould = (mouldsRaw || []).find((m) => m.mould_code === o.mould_code);
        mouldStatsMap.set(mouldKey, {
          id: mouldKey,
          mouldCode: mouldKey,
          mouldName: o.use_mould ? (o.mould_name || masterMould?.mould_name || mouldKey) : 'Direct / Bulk Fill',
          mouldCategory: o.use_mould ? (masterMould?.mould_category || 'Popsicle / Kulfi Mould') : 'Bulk Tubs / Gallons',
          capacityMl: toNum(o.capacity_ml || masterMould?.capacity_ml || 0),
          cavities: toNum(o.cavities || masterMould?.cavity_count || 1),
          runsCount: 0,
          batchesSet: new Set(),
          totalTrays: 0,
          mixUsedMl: 0,
          wasteMl: 0,
          plannedQty: 0,
          actualYield: 0,
          totalCost: 0,
        });
      }
      const mStat = mouldStatsMap.get(mouldKey);
      mStat.runsCount += 1;
      mStat.batchesSet.add(refNo);
      mStat.totalTrays += toNum(o.trays);
      mStat.mixUsedMl = round2(mStat.mixUsedMl + allocMl);
      mStat.wasteMl = round2(mStat.wasteMl + wasteMl);
      mStat.plannedQty = round4(mStat.plannedQty + plannedQty);
      mStat.actualYield = round4(mStat.actualYield + actualYield);
      mStat.totalCost = round2(mStat.totalCost + outTotalCost);

      outputRecords.push({
        id: o.id,
        batchId: pb.id,
        referenceNo: refNo,
        dayNo: toNum(o.day_no, 1),
        dayLabel: `Day ${toNum(o.day_no, 1)}`,
        productionDate: toIsoDate(o.day_production_date || o.created_at),
        productId: o.product_id,
        code: prodMeta,
        name: o.product_name || 'Finished Product',
        category: catName,
        subcategory: o.subcategory_name || '—',
        uom,
        productBatchNo: o.product_batch_no || '—',
        productSerialNo: o.product_serial_no || '—',
        formatMode: o.use_mould ? mouldLabel : 'Direct Pour',
        mouldCode: o.use_mould ? (o.mould_code || 'MOULD') : 'DIRECT',
        trays: toNum(o.trays),
        cavities: toNum(o.cavities),
        allocatedMixMl: allocMl,
        wasteMl,
        plannedQty,
        actualYield,
        rejectQty,
        efficiencyPct: yieldEffPct,
        addedRmCount: prms.length,
        baseRmCost: outBaseCost,
        addedRmCost: outProdRmCost,
        flavoursCost: outFlavourCost,
        packagingCost: outPackagingCost,
        labourCost: outLabourCost,
        ebCost: outEbCost,
        totalCost: outTotalCost,
        unitCost: outUnitCost,
        salePrice,
        gstPct: prodGstPct,
        saleExclGst: saleExcl,
        saleTax: saleTax,
        saleInclGst: saleIncl,
        estMargin: round2(saleExcl - outTotalCost),
        lotRemainingQty: matchedLot ? matchedLot.remainingQty : 0,
        lotDispatchedQty: matchedLot ? matchedLot.dispatchedQty : 0,
        qcStatus: o.qc_status || 'EXEMPT',
        pushedToSales: Boolean(o.pushed_to_sales),
      });
    }

    // Fallback to legacy rm_usage if this batch had no production_batch_rm_line entries
    if (formulatedBaseLines.length === 0 && (legacyUsagesRaw || []).some((lu) => lu.batch_id === pb.id)) {
      const bUsages = legacyUsagesRaw.filter((lu) => lu.batch_id === pb.id);
      for (const lu of bUsages) {
        const qty = round4(lu.actual_used_qty || lu.required_qty);
        const rate = toNum(lu.unit_cost);
        const lCost = round2(toNum(lu.total_cost) > 0 ? lu.total_cost : qty * rate);
        const rmCat = lu.rm_category || rmMasterMap.get(lu.rm_id)?.category?.name || 'General';
        const isPack = /packing|stick|roll|box|carton/i.test(`${rmCat} ${lu.rm_name}`);
        const role = isPack ? 'Packaging / Stick' : 'Added / Base Material';
        const taxRef = byRmKey.get(String(lu.rm_id || '').toUpperCase()) || byRmKey.get(String(lu.rm_code || '').toUpperCase()) || null;
        const taxSplit = resolveLineTaxBreakdown(qty, rate, lCost, taxRef, 1);
        const laList = legacyAllocsByUsage.get(lu.id) || [];
        const lotNo = laList[0]?.lot_number || lu.internal_batch_no || 'LEGACY-LOT';

        rmAllocationRecords.push({
          id: `leg-${lu.id}`,
          batchId: pb.id,
          referenceNo: refNo,
          dayNo: 1,
          dayLabel: 'Legacy Run',
          productionDate: toIsoDate(pb.start_date || pb.created_at),
          usedFor: pb.product_name || 'Batch Output',
          productCode: pb.product_code || 'PROD',
          productCategory: 'Legacy',
          role,
          rmId: lu.rm_id,
          code: lu.rm_code || 'RM',
          name: lu.rm_name || 'Raw Material',
          category: rmCat,
          uom: normalizeUomLabel(lu.selected_uom, 'unit'),
          qty,
          liquidMl: 0,
          formulationPct: null,
          formulationLabel: '—',
          lotNumber: lotNo,
          expiryDate: toIsoDate(lu.expiry_date),
          poRef: laList[0]?.po_number || 'Legacy',
          unitRate: round4(rate),
          gstPct: taxSplit.gstPct,
          exclTax: taxSplit.exclTax,
          tax: taxSplit.tax,
          withTax: taxSplit.withTax,
          totalCost: lCost,
        });

        accumulateUniqueRm({
          rmId: lu.rm_id,
          rmCode: lu.rm_code,
          rmName: lu.rm_name,
          category: rmCat,
          role,
          uom: normalizeUomLabel(lu.selected_uom, 'unit'),
          consumedQty: qty,
          liquidMl: 0,
          exclTax: taxSplit.exclTax,
          tax: taxSplit.tax,
          withTax: taxSplit.withTax,
          batchRef: refNo,
          lotNo,
          outputKey: `leg-${pb.id}`,
        });
      }
    }

    // Days processing (with staff hours, stages cycle duration, mix progression)
    let totalBatchStageMinutes = 0;
    let totalBatchStaffHours = 0;
    const batchStaffNamesSet = new Set();

    for (const d of bDays) {
      const dOuts = outputsByDay.get(d.id) || [];
      const dStages = Array.isArray(d.timeline_stages) ? d.timeline_stages : [];
      const stageMins = safeStageDurationMinutes(dStages);
      totalBatchStageMinutes += stageMins;

      for (const st of dStages) {
        const sName = st?.name || st?.id || 'Stage';
        const mins = Math.round(toNum(st?.durationHours) * 60 + toNum(st?.durationMinutes));
        if (!stageStatsMap.has(sName)) {
          stageStatsMap.set(sName, {
            id: sName,
            stageName: sName,
            category: st?.category || 'Processing',
            temperature: st?.temperature || st?.defaultTemp || '—',
            occurrences: 0,
            totalMinutes: 0,
            batchesSet: new Set(),
          });
        }
        const stRec = stageStatsMap.get(sName);
        stRec.occurrences += 1;
        stRec.totalMinutes += mins;
        stRec.batchesSet.add(refNo);
      }

      const dStaffList = Array.isArray(d.assigned_users) ? d.assigned_users : [];
      let dayStaffHours = 0;
      const dayStaffNames = [];
      for (const u of dStaffList) {
        const sName = parseStaffName(u);
        if (!sName) continue;
        dayStaffNames.push(sName);
        batchStaffNamesSet.add(sName);
        const hrs = toNum(u?.hours, 8) + toNum(u?.minutes) / 60;
        const wage = toNum(u?.amount || u?.daySalary);
        dayStaffHours += hrs;

        const staffKey = u?.empId ? `${u.empId}::${sName}` : sName;
        if (!staffMap.has(staffKey)) {
          staffMap.set(staffKey, {
            id: staffKey,
            empId: u?.empId || '—',
            name: sName,
            role: String(u?.role || 'PRODUCTION_STAFF').replace(/_/g, ' '),
            daysWorked: 0,
            batchesSet: new Set(),
            totalHours: 0,
            totalWages: 0,
            mixHandledMl: 0,
            unitsProduced: 0,
          });
        }
        const sRec = staffMap.get(staffKey);
        sRec.daysWorked += 1;
        sRec.batchesSet.add(refNo);
        sRec.totalHours = round2(sRec.totalHours + hrs);
        sRec.totalWages = round2(sRec.totalWages + wage);
        sRec.mixHandledMl = round2(sRec.mixHandledMl + toNum(d.allocated_mix_ml));
        sRec.unitsProduced = round4(sRec.unitsProduced + toNum(d.total_output_qty));
      }
      totalBatchStaffHours = round2(totalBatchStaffHours + dayStaffHours);

      const openingMl = round2(d.opening_mix_ml);
      const allocMl = round2(d.allocated_mix_ml);
      const wasteMl = round2(d.waste_ml);
      const remMl = round2(d.remaining_mix_ml);
      const utilPct = openingMl > 0 ? round2((allocMl / openingMl) * 100) : 0;
      const dPlanQty = round4(dOuts.reduce((s, o) => s + toNum(o.theoretical_qty || o.actual_yield), 0));
      const dActQty = round4(toNum(d.total_output_qty) || dOuts.reduce((s, o) => s + toNum(o.actual_yield), 0));
      const dRejQty = round4(toNum(d.total_rejected_qty));
      const dEffPct = dPlanQty > 0 ? round2((dActQty / dPlanQty) * 100) : (dActQty > 0 ? 100 : 0);
      const dBaseCost = round2(d.base_rm_cost);
      const dAddRmCost = round2(d.product_rm_cost);
      const dLabCost = round2(d.labour_total_cost);
      const dEbCost = round2(d.eb_total_cost);
      const dOhCost = round2(d.overhead_amt);
      const dGrandTotal = round2(d.day_grand_total || (dBaseCost + dAddRmCost + dLabCost + dEbCost + dOhCost));

      dayRecords.push({
        id: d.id,
        batchId: pb.id,
        referenceNo: refNo,
        baseName,
        dayNo: toNum(d.day_no, 1),
        dayLabel: d.day_label || `Day ${toNum(d.day_no, 1)}`,
        productionDate: toIsoDate(d.production_date || d.created_at),
        dayBatchCode: d.day_batch_code || '—',
        status: d.status || 'COMPLETED',
        qcStatus: d.qc_status || 'EXEMPT',
        pushedToSales: Boolean(d.pushed_to_sales),
        openingMixMl: openingMl,
        allocatedMixMl: allocMl,
        wasteMl,
        remainingMixMl: remMl,
        poolUtilPct: utilPct,
        outputsCount: dOuts.length,
        plannedQty: dPlanQty,
        actualYield: dActQty,
        rejectedQty: dRejQty,
        efficiencyPct: dEffPct,
        baseRmCost: dBaseCost,
        addedRmCost: dAddRmCost,
        labourCost: dLabCost,
        ebUnitsKwh: round2(d.eb_units_kwh),
        ebCost: dEbCost,
        overheadCost: dOhCost,
        dayGrandTotal: dGrandTotal,
        costPerUnit: dActQty > 0 ? round2(dGrandTotal / dActQty) : 0,
        staffCount: dayStaffNames.length,
        staffNames: dayStaffNames.length > 0 ? dayStaffNames.join(', ') : (d.started_by || d.completed_by || 'Floor Staff'),
        staffHours: round2(dayStaffHours),
        stageMinutes: stageMins,
        stageDurationText: formatDurationHM(stageMins),
        timelineStages: dStages,
        dayColorIdx: Math.max(0, toNum(d.day_no, 1) - 1) % 6,
      });
    }

    // Batch aggregate cost & performance
    const subTotal = round2(toNum(pb.sub_total) > 0 ? pb.sub_total : (headerBaseCost + batchAddedRmCost));
    const baseMixCost = headerBaseCost > 0 ? headerBaseCost : round2(Math.max(0, subTotal - batchAddedRmCost));
    const addedRmCost = batchAddedRmCost > 0 ? batchAddedRmCost : round2(Math.max(0, subTotal - baseMixCost));
    const flavoursCost = batchFlavoursCost > 0 ? batchFlavoursCost : round2(Math.max(0, addedRmCost - batchPackagingCost));
    const packagingCost = batchPackagingCost;
    const totalRmCost = round2(subTotal > 0 ? subTotal : (baseMixCost + addedRmCost));

    const labourCost = round2(toNum(pb.labour_total_cost) || bDays.reduce((s, d) => s + toNum(d.labour_total_cost), 0));
    const ebCost = round2(toNum(pb.eb_total_cost) || bDays.reduce((s, d) => s + toNum(d.eb_total_cost), 0));
    const ebUnitsKwh = round2(toNum(pb.eb_units_kwh) || bDays.reduce((s, d) => s + toNum(d.eb_units_kwh), 0));
    const overheadCost = round2(toNum(pb.overhead_amt) || bDays.reduce((s, d) => s + toNum(d.overhead_amt), 0));
    const wastageAmt = round2(pb.wastage_amt);
    const conversionCost = round2(labourCost + ebCost + overheadCost);
    const grandTotal = round2(toNum(pb.grand_total) > 0 ? pb.grand_total : (totalRmCost + conversionCost));

    const matExclTax = round2(baseExclTax + batchAddedExclTax);
    const matTaxAmt = round2(baseTaxAmt + batchAddedTaxAmt);
    const matWithTax = round2(baseWithTax + batchAddedWithTax);

    const plannedQty = round2(toNum(pb.quantity) || batchOutputsPlanned);
    const goodQty = round2(toNum(pb.good_quantity) || batchOutputsActual || toNum(pb.actual_output));
    const rejectedQty = round2(toNum(pb.rejected_quantity) || batchOutputsReject);
    const scrapQty = round2(pb.scrap_quantity);
    const targetYieldPct = plannedQty > 0 ? round2((goodQty / plannedQty) * 100) : 0;
    const floorRunYieldPct = batchOutputsPlanned > 0 ? round2((goodQty / batchOutputsPlanned) * 100) : targetYieldPct;
    const unitCost = toNum(pb.cost_per_unit) > 0 ? round2(pb.cost_per_unit) : (goodQty > 0 ? round2(grandTotal / goodQty) : 0);

    const dayAllocatedSumMl = round2(bDays.reduce((s, d) => s + toNum(d.allocated_mix_ml), 0) || batchAllocatedMl);
    const dayWasteSumMl = round2(bDays.reduce((s, d) => s + toNum(d.waste_ml), 0) || batchOutputWasteMl);
    const unallocatedCarryMl = round2(pb.remaining_mix_balance_ml ?? Math.max(0, postEvapMixMl - dayAllocatedSumMl));
    const mixPoolUtilPct = postEvapMixMl > 0 ? round2((dayAllocatedSumMl / postEvapMixMl) * 100) : 0;

    let cycleTimeHours = null;
    if (pb.start_date && pb.complete_date) {
      cycleTimeHours = round2(Math.max(0, (new Date(pb.complete_date) - new Date(pb.start_date)) / (1000 * 60 * 60)));
    }
    const batchFallbackStages = Array.isArray(pb.timeline_stages?.stages)
      ? pb.timeline_stages.stages
      : (Array.isArray(pb.timeline_stages) ? pb.timeline_stages : []);
    const effStageMinutes = totalBatchStageMinutes > 0 ? totalBatchStageMinutes : safeStageDurationMinutes(batchFallbackStages);

    const batchLots = filteredLots.filter((l) => l.batchId === pb.id);
    const lotInitialSum = round4(batchLots.reduce((s, l) => s + l.initialQty, 0));
    const lotRemSum = round4(batchLots.reduce((s, l) => s + l.remainingQty, 0));
    const lotDispSum = round4(batchLots.reduce((s, l) => s + l.dispatchedQty, 0));

    // Unique products & categories touched inside this batch
    const prodNamesSet = new Set(bOuts.map((o) => `${o.product_code || 'SKU'} ${o.product_name || ''}`.trim()));
    const dayAllocatedBaseCostSum = round2(bDays.reduce((s, d) => s + toNum(d.base_rm_cost), 0));

    // Accumulate Base Master behavior summary
    if (!baseRecipeMap.has(baseName)) {
      baseRecipeMap.set(baseName, {
        id: baseName,
        baseName,
        baseCode: pb.base_code || 'BASE',
        batchesCount: 0,
        daysCount: 0,
        outputsCount: 0,
        preEvapMl: 0,
        evapLossMl: 0,
        postEvapMl: 0,
        allocatedMl: 0,
        wasteMl: 0,
        baseMixCost: 0,
        addedRmCost: 0,
        conversionCost: 0,
        grandTotal: 0,
        goodQty: 0,
        saleInclGst: 0,
      });
    }
    const brRec = baseRecipeMap.get(baseName);
    brRec.batchesCount += 1;
    brRec.daysCount += bDays.length;
    brRec.outputsCount += bOuts.length;
    brRec.preEvapMl = round2(brRec.preEvapMl + preEvapMl);
    brRec.evapLossMl = round2(brRec.evapLossMl + evapLossMl);
    brRec.postEvapMl = round2(brRec.postEvapMl + postEvapMixMl);
    brRec.allocatedMl = round2(brRec.allocatedMl + dayAllocatedSumMl);
    brRec.wasteMl = round2(brRec.wasteMl + dayWasteSumMl);
    brRec.baseMixCost = round2(brRec.baseMixCost + baseMixCost);
    brRec.addedRmCost = round2(brRec.addedRmCost + addedRmCost);
    brRec.conversionCost = round2(brRec.conversionCost + conversionCost);
    brRec.grandTotal = round2(brRec.grandTotal + grandTotal);
    brRec.goodQty = round4(brRec.goodQty + goodQty);
    brRec.saleInclGst = round2(brRec.saleInclGst + batchSaleInclGst);

    const firstDayDate = bDays.length > 0 ? toIsoDate(bDays[0].production_date || bDays[0].created_at) : toIsoDate(pb.start_date);
    const lastDayDate = bDays.length > 0 ? toIsoDate(bDays[bDays.length - 1].production_date || bDays[bDays.length - 1].created_at) : toIsoDate(pb.complete_date);

    batchRecords.push({
      id: pb.id,
      referenceNo: refNo,
      batchNo: pb.batch_no || refNo,
      shortBatchCode: pb.short_batch_code || '—',
      productionType: String(pb.production_type || 'STANDARD').toUpperCase(),
      status: pb.status || 'Planned',
      qcStatus: pb.qc_status || 'EXEMPT',
      isFinalized: Boolean(pb.is_finalized || pb.status === 'Completed'),
      shift: pb.shift || 'Morning',
      machineLine: pb.machine_line || 'Main Processing Line',
      baseName,
      baseCode: pb.base_code || 'BASE',
      templateName: pb.template_name || null,
      orderDocNo: pb.order_doc_no || null,
      productCode: pb.product_code || '—',
      productName: bOuts.length > 1
        ? `${bOuts.length} SKUs (${[...prodNamesSet].slice(0, 2).join(', ')}${prodNamesSet.size > 2 ? ` +${prodNamesSet.size - 2}` : ''})`
        : (bOuts[0]?.product_name || pb.product_name || 'Standard Batch'),
      uniqueSkusCount: prodNamesSet.size || (pb.product_id ? 1 : 0),
      outputsCount: bOuts.length,
      daysCount: bDays.length,
      firstDayDate,
      lastDayDate,
      startDate: toIsoDate(pb.start_date || pb.created_at),
      completeDate: toIsoDate(pb.complete_date),
      expiryDate: toIsoDate(pb.expiry_date),
      creatorName: pb.creator_name || pb.started_by || 'Production',
      completedBy: pb.completed_by || '—',
      staffCount: batchStaffNamesSet.size,
      staffHours: totalBatchStaffHours,
      cycleTimeHours,
      stageMinutes: effStageMinutes,
      stageDurationText: formatDurationHM(effStageMinutes),
      // Tank & Evap Behavior
      preEvapMl,
      evapRatePct,
      evapLossMl,
      postEvapMixMl,
      allocatedMixMl: dayAllocatedSumMl,
      wasteMixMl: dayWasteSumMl,
      unallocatedCarryMl,
      mixPoolUtilPct,
      preEvapRatePerMl,
      postEvapRatePerMl,
      absorbedEvapValue,
      // Costs & Tax Attribution
      baseMixCost,
      dayAllocatedBaseCost: dayAllocatedBaseCostSum,
      addedRmCost,
      flavoursCost,
      packagingCost,
      totalRmCost,
      matExclTax,
      matTaxAmt,
      matWithTax,
      labourCost,
      ebUnitsKwh,
      ebCost,
      overheadCost,
      wastageAmt,
      conversionCost,
      grandTotal,
      // Yield & Output Valuation
      plannedQty,
      outputsPlannedQty: round2(batchOutputsPlanned),
      goodQty,
      rejectedQty,
      scrapQty,
      efficiencyPct: targetYieldPct,
      floorRunYieldPct,
      unitCost,
      saleExclGst: batchSaleExclGst,
      saleTaxAmt: batchSaleTaxAmt,
      saleInclGst: batchSaleInclGst,
      estGrossProfit: round2(batchSaleExclGst - grandTotal),
      estMarginPct: batchSaleExclGst > 0 ? round2(((batchSaleExclGst - grandTotal) / batchSaleExclGst) * 100) : 0,
      lotsCreatedCount: batchLots.length,
      lotInitialQty: lotInitialSum,
      lotRemainingQty: lotRemSum,
      lotDispatchedQty: lotDispSum,
      addedRmLinesCount: batchAddedRmCount,
      baseLinesCount: formulatedBaseLines.length,
      pauseHistoryCount: Array.isArray(pb.pause_history) ? pb.pause_history.length : 0,
    });
  }

  // Finalize Unique RM Summary
  const uniqueRmSummary = [...uniqueRmMap.values()]
    .map((u) => ({
      id: u.id,
      rmId: u.rmId,
      code: u.code,
      name: u.name,
      category: u.category,
      role: u.rolesSet.size > 1 ? [...u.rolesSet].join(' + ') : u.role,
      uom: u.uom,
      consumedQty: u.consumedQty,
      liquidMl: u.liquidMl,
      batchesCount: u.batchesSet.size,
      batchesList: [...u.batchesSet].join(', '),
      lotsCount: u.lotsSet.size,
      lotsList: [...u.lotsSet].slice(0, 4).join(', ') + (u.lotsSet.size > 4 ? ` +${u.lotsSet.size - 4}` : ''),
      outputsCount: u.outputsSet.size,
      usagesCount: u.usagesCount,
      exclTax: u.exclTax,
      tax: u.tax,
      withTax: u.withTax,
      avgRate: u.consumedQty > 0 ? round4(u.withTax / u.consumedQty) : 0,
    }))
    .sort((a, b) => b.withTax - a.withTax);

  // Finalize Mould Behavior
  const mouldUtilization = [...mouldStatsMap.values()]
    .map((m) => ({
      id: m.id,
      mouldCode: m.mouldCode,
      mouldName: m.mouldName,
      mouldCategory: m.mouldCategory,
      capacityMl: m.capacityMl,
      cavities: m.cavities,
      runsCount: m.runsCount,
      batchesCount: m.batchesSet.size,
      totalTrays: m.totalTrays,
      mixUsedMl: m.mixUsedMl,
      mixUsedLtr: round2(m.mixUsedMl / 1000),
      wasteMl: m.wasteMl,
      wastePct: m.mixUsedMl > 0 ? round2((m.wasteMl / m.mixUsedMl) * 100) : 0,
      plannedQty: m.plannedQty,
      actualYield: m.actualYield,
      efficiencyPct: m.plannedQty > 0 ? round2((m.actualYield / m.plannedQty) * 100) : 0,
      totalCost: m.totalCost,
      avgCostPerUnit: m.actualYield > 0 ? round2(m.totalCost / m.actualYield) : 0,
    }))
    .sort((a, b) => b.actualYield - a.actualYield);

  // Finalize Base Master Behavior
  const baseMasterSummary = [...baseRecipeMap.values()]
    .map((b) => ({
      ...b,
      preEvapLtr: round2(b.preEvapMl / 1000),
      evapLossLtr: round2(b.evapLossMl / 1000),
      postEvapLtr: round2(b.postEvapMl / 1000),
      allocatedLtr: round2(b.allocatedMl / 1000),
      wasteLtr: round2(b.wasteMl / 1000),
      avgEvapPct: b.preEvapMl > 0 ? round2((b.evapLossMl / b.preEvapMl) * 100) : 0,
      postEvapCostPerLtr: b.postEvapMl > 0 ? round2((b.baseMixCost / b.postEvapMl) * 1000) : 0,
      unitCost: b.goodQty > 0 ? round2(b.grandTotal / b.goodQty) : 0,
    }))
    .sort((a, b) => b.grandTotal - a.grandTotal);

  // Finalize Staff Performance
  const staffPerformance = [...staffMap.values()]
    .map((s) => ({
      id: s.id,
      empId: s.empId,
      name: s.name,
      role: s.role,
      daysWorked: s.daysWorked,
      batchesCount: s.batchesSet.size,
      totalHours: s.totalHours,
      totalWages: s.totalWages,
      avgHourlyRate: s.totalHours > 0 ? round2(s.totalWages / s.totalHours) : 0,
      mixHandledLtr: round2(s.mixHandledMl / 1000),
      unitsProduced: s.unitsProduced,
    }))
    .sort((a, b) => b.totalWages - a.totalWages);

  // Finalize Stage Timeline Behavior
  const stageTimeline = [...stageStatsMap.values()]
    .map((st) => ({
      id: st.id,
      stageName: st.stageName,
      category: st.category,
      temperature: st.temperature,
      occurrences: st.occurrences,
      batchesCount: st.batchesSet.size,
      totalMinutes: st.totalMinutes,
      totalHours: round2(st.totalMinutes / 60),
      avgMinutes: st.occurrences > 0 ? Math.round(st.totalMinutes / st.occurrences) : 0,
      durationText: formatDurationHM(st.totalMinutes),
    }))
    .sort((a, b) => b.totalMinutes - a.totalMinutes);

  // Grand Summary Rollups
  const totalBatches = batchRecords.length;
  const totalDaysCount = dayRecords.length;
  const totalOutputsCount = outputRecords.length;
  const completedCount = batchRecords.filter((b) => String(b.status).toLowerCase() === 'completed').length;
  const inProgressCount = batchRecords.filter((b) => String(b.status).toLowerCase().includes('progress')).length;
  const plannedCount = batchRecords.filter((b) => ['draft', 'planned', 'pending'].includes(String(b.status).toLowerCase())).length;

  const statusCounts = {};
  for (const b of batchRecords) {
    statusCounts[b.status] = (statusCounts[b.status] || 0) + 1;
  }

  const totalBaseMixCost = round2(batchRecords.reduce((s, b) => s + b.baseMixCost, 0));
  const totalAddedRmCost = round2(batchRecords.reduce((s, b) => s + b.addedRmCost, 0));
  const totalFlavoursCost = round2(batchRecords.reduce((s, b) => s + b.flavoursCost, 0));
  const totalPackagingCost = round2(batchRecords.reduce((s, b) => s + b.packagingCost, 0));
  const totalRmSubTotal = round2(batchRecords.reduce((s, b) => s + b.totalRmCost, 0));

  const totalMatExclTax = round2(batchRecords.reduce((s, b) => s + b.matExclTax, 0));
  const totalMatTax = round2(batchRecords.reduce((s, b) => s + b.matTaxAmt, 0));
  const totalMatWithTax = round2(batchRecords.reduce((s, b) => s + b.matWithTax, 0));

  const totalLabourCost = round2(batchRecords.reduce((s, b) => s + b.labourCost, 0));
  const totalEbCost = round2(batchRecords.reduce((s, b) => s + b.ebCost, 0));
  const totalEbKwh = round2(batchRecords.reduce((s, b) => s + b.ebUnitsKwh, 0));
  const totalOverheadCost = round2(batchRecords.reduce((s, b) => s + b.overheadCost, 0));
  const totalWastageAmt = round2(batchRecords.reduce((s, b) => s + b.wastageAmt, 0));
  const totalConversionCost = round2(totalLabourCost + totalEbCost + totalOverheadCost);
  const totalGrandCost = round2(batchRecords.reduce((s, b) => s + b.grandTotal, 0));

  // Total production value with material tax breakdown + conversion costs
  const totalProdExclTax = round2(totalMatExclTax + totalConversionCost);
  const totalProdTax = totalMatTax;
  const totalProdWithTax = round2(totalMatWithTax + totalConversionCost);

  const totalPreEvapLtr = round2(batchRecords.reduce((s, b) => s + b.preEvapMl, 0) / 1000);
  const totalEvapLossLtr = round2(batchRecords.reduce((s, b) => s + b.evapLossMl, 0) / 1000);
  const totalPostEvapLtr = round2(batchRecords.reduce((s, b) => s + b.postEvapMixMl, 0) / 1000);
  const totalAllocatedLtr = round2(batchRecords.reduce((s, b) => s + b.allocatedMixMl, 0) / 1000);
  const totalWasteLtr = round2(batchRecords.reduce((s, b) => s + b.wasteMixMl, 0) / 1000);
  const totalCarryMl = round2(batchRecords.reduce((s, b) => s + b.unallocatedCarryMl, 0));

  const totalPlannedQty = round2(batchRecords.reduce((s, b) => s + b.plannedQty, 0));
  const totalGoodQty = round2(batchRecords.reduce((s, b) => s + b.goodQty, 0));
  const totalRejectedQty = round2(batchRecords.reduce((s, b) => s + b.rejectedQty, 0));
  const totalScrapQty = round2(batchRecords.reduce((s, b) => s + b.scrapQty, 0));

  const totalSaleExclGst = round2(batchRecords.reduce((s, b) => s + b.saleExclGst, 0));
  const totalSaleTax = round2(batchRecords.reduce((s, b) => s + b.saleTaxAmt, 0));
  const totalSaleInclGst = round2(batchRecords.reduce((s, b) => s + b.saleInclGst, 0));
  const totalEstGrossProfit = round2(totalSaleExclGst - totalGrandCost);
  const overallMarginPct = totalSaleExclGst > 0 ? round2((totalEstGrossProfit / totalSaleExclGst) * 100) : 0;

  const avgEvapRatePct = totalPreEvapLtr > 0 ? round2((totalEvapLossLtr / totalPreEvapLtr) * 100) : 0;
  const overallEfficiencyPct = totalPlannedQty > 0 ? round2((totalGoodQty / totalPlannedQty) * 100) : 0;
  const floorRunYieldPct = batchRecords.reduce((s, b) => s + b.outputsPlannedQty, 0) > 0
    ? round2((totalGoodQty / batchRecords.reduce((s, b) => s + b.outputsPlannedQty, 0)) * 100)
    : 100;
  const avgUnitCost = totalGoodQty > 0 ? round2(totalGrandCost / totalGoodQty) : 0;

  const totalLotInitialQty = round4(filteredLots.reduce((s, l) => s + l.initialQty, 0));
  const totalLotRemQty = round4(filteredLots.reduce((s, l) => s + l.remainingQty, 0));
  const totalLotDispQty = round4(filteredLots.reduce((s, l) => s + l.dispatchedQty, 0));

  // Build 10 Rich Chart Datasets
  const charts = {
    batchCostComposition: [...batchRecords].reverse().map((b) => ({
      id: b.id,
      name: b.referenceNo,
      baseMixCost: b.baseMixCost,
      flavoursCost: b.flavoursCost,
      packagingCost: b.packagingCost,
      labourCost: b.labourCost,
      ebCost: b.ebCost,
      overheadCost: b.overheadCost,
      totalCost: b.grandTotal,
      saleInclGst: b.saleInclGst,
      count: b.outputsCount,
    })),
    evaporationMixBehavior: [...batchRecords].reverse().map((b) => ({
      id: b.id,
      name: b.referenceNo,
      preEvapLtr: round2(b.preEvapMl / 1000),
      evapLossLtr: round2(b.evapLossMl / 1000),
      postEvapLtr: round2(b.postEvapMixMl / 1000),
      allocatedLtr: round2(b.allocatedMixMl / 1000),
      wasteLtr: round2(b.wasteMixMl / 1000),
      evapRatePct: b.evapRatePct,
      count: b.daysCount,
    })),
    batchYieldEfficiency: [...batchRecords].reverse().map((b) => ({
      id: b.id,
      name: b.referenceNo,
      plannedQty: b.plannedQty,
      goodQty: b.goodQty,
      efficiencyPct: b.efficiencyPct,
      floorRunYieldPct: b.floorRunYieldPct,
      unitCost: b.unitCost,
      count: b.outputsCount,
    })),
    costComponentShare: [
      { name: 'Base Mix Formulation', value: totalBaseMixCost, count: baseFormulationRecords.length },
      { name: 'Flavours & Mix-Ins', value: totalFlavoursCost },
      { name: 'Packaging & Sticks', value: totalPackagingCost },
      { name: 'Direct Floor Labour', value: totalLabourCost, count: totalDaysCount },
      { name: 'Electricity & EB', value: totalEbCost },
      { name: 'Factory Overheads', value: totalOverheadCost },
    ].filter((c) => c.value > 0),
    dayByDayTrend: [...dayRecords]
      .sort((a, b) => new Date(a.productionDate || 0) - new Date(b.productionDate || 0) || a.dayNo - b.dayNo)
      .map((d) => ({
        batchId: d.batchId,
        name: `${d.referenceNo.slice(-4)} D${d.dayNo}`,
        goodQty: d.actualYield,
        plannedQty: d.plannedQty,
        mixLtr: round2(d.allocatedMixMl / 1000),
        baseRmCost: d.baseRmCost,
        addedRmCost: d.addedRmCost,
        labourCost: d.labourCost,
        totalCost: d.dayGrandTotal,
        count: d.outputsCount,
      })),
    categoryProduction: (() => {
      const catMap = new Map();
      for (const o of outputRecords) {
        const key = o.category || 'General';
        if (!catMap.has(key)) {
          catMap.set(key, { name: key, count: 0, goodQty: 0, totalCost: 0, saleExclGst: 0, saleTax: 0, saleInclGst: 0, estMargin: 0 });
        }
        const c = catMap.get(key);
        c.count += 1;
        c.goodQty = round4(c.goodQty + o.actualYield);
        c.totalCost = round2(c.totalCost + o.totalCost);
        c.saleExclGst = round2(c.saleExclGst + o.saleExclGst);
        c.saleTax = round2(c.saleTax + o.saleTax);
        c.saleInclGst = round2(c.saleInclGst + o.saleInclGst);
        c.estMargin = round2(c.saleExclGst - c.totalCost);
      }
      return [...catMap.values()].sort((a, b) => b.saleInclGst - a.saleInclGst);
    })(),
    topProducedSkus: (() => {
      const skuMap = new Map();
      for (const o of outputRecords) {
        const key = `${o.code} ${o.name}`.trim();
        if (!skuMap.has(key)) {
          skuMap.set(key, { name: key, count: 0, goodQty: 0, totalCost: 0, saleExclGst: 0, saleInclGst: 0, dispatchedQty: 0 });
        }
        const s = skuMap.get(key);
        s.count += 1;
        s.goodQty = round4(s.goodQty + o.actualYield);
        s.totalCost = round2(s.totalCost + o.totalCost);
        s.saleExclGst = round2(s.saleExclGst + o.saleExclGst);
        s.saleInclGst = round2(s.saleInclGst + o.saleInclGst);
        s.dispatchedQty = round4(s.dispatchedQty + o.lotDispatchedQty);
      }
      return [...skuMap.values()].sort((a, b) => b.totalCost - a.totalCost).slice(0, 12);
    })(),
    topConsumedRms: uniqueRmSummary.slice(0, 12).map((u) => ({
      name: `${u.code} ${u.name}`,
      consumedQty: u.consumedQty,
      exclTax: u.exclTax,
      tax: u.tax,
      withTax: u.withTax,
      count: u.usagesCount,
    })),
    mouldBehavior: mouldUtilization.map((m) => ({
      name: m.mouldCode === 'DIRECT-POUR' ? 'Bulk/Gallon Pour' : m.mouldCode,
      mixUsedLtr: m.mixUsedLtr,
      plannedQty: m.plannedQty,
      actualYield: m.actualYield,
      wasteMl: m.wasteMl,
      totalCost: m.totalCost,
      count: m.runsCount,
    })),
    staffBehaviour: staffPerformance.slice(0, 12).map((s) => ({
      name: s.name,
      totalWages: s.totalWages,
      totalHours: s.totalHours,
      daysWorked: s.daysWorked,
      unitsProduced: s.unitsProduced,
      count: s.daysWorked,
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
    filterOptions,
    summary: {
      totalBatches,
      completedCount,
      inProgressCount,
      plannedCount,
      deletedBatchesCount,
      totalDaysCount,
      totalOutputsCount,
      uniqueProductsCount: new Set(outputRecords.map((o) => o.productId || o.code)).size,
      uniqueRmsCount: uniqueRmSummary.length,
      mouldsUsedCount: mouldUtilization.length,
      basesMasterCount: (basesRaw || []).length,
      mouldsMasterCount: (mouldsRaw || []).length,
      totalStaffCount: staffPerformance.length,
      totalStaffHours: round2(staffPerformance.reduce((s, x) => s + x.totalHours, 0)),
      // Mix & Evap
      totalPreEvapLtr,
      totalEvapLossLtr,
      avgEvapRatePct,
      totalPostEvapLtr,
      totalAllocatedLtr,
      totalWasteLtr,
      totalCarryMl,
      // Costs & Tax Attribution
      totalBaseMixCost,
      totalAddedRmCost,
      totalFlavoursCost,
      totalPackagingCost,
      totalRmSubTotal,
      totalMatExclTax,
      totalMatTax,
      totalMatWithTax,
      totalLabourCost,
      totalEbCost,
      totalEbKwh,
      totalOverheadCost,
      totalWastageAmt,
      totalConversionCost,
      totalGrandCost,
      totalProdExclTax,
      totalProdTax,
      totalProdWithTax,
      // Yield & Sales Valuation
      totalPlannedQty,
      totalGoodQty,
      totalRejectedQty,
      totalScrapQty,
      overallEfficiencyPct,
      floorRunYieldPct,
      avgUnitCost,
      totalSaleExclGst,
      totalSaleTax,
      totalSaleInclGst,
      totalEstGrossProfit,
      overallMarginPct,
      // Stock Lots
      stockLotsCount: filteredLots.length,
      totalLotInitialQty,
      totalLotRemQty,
      totalLotDispQty,
      lotSellThroughPct: totalLotInitialQty > 0 ? round2((totalLotDispQty / totalLotInitialQty) * 100) : 0,
      statusCounts,
    },
    batches: batchRecords,
    days: dayRecords,
    outputs: outputRecords,
    baseFormulations: baseFormulationRecords,
    rmAllocations: rmAllocationRecords,
    uniqueRmSummary,
    mouldUtilization,
    baseMasterSummary,
    staffPerformance,
    stageTimeline,
    stockLots: filteredLots,
    charts,
    // Legacy compatibility envelope
    data: batchRecords,
    aggregates: {
      totalBatches,
      statusCounts,
      avgYieldPercent: overallEfficiencyPct,
      floorRunYieldPct,
      totalBatchCost: totalGrandCost.toFixed(2),
      totalPlannedOutput: totalPlannedQty.toFixed(2),
      totalActualOutput: totalGoodQty.toFixed(2),
    },
    pagination: {
      page: 1,
      pageSize: Math.max(20, batchRecords.length),
      totalRecords: batchRecords.length,
      totalPages: 1,
    },
  };
}

module.exports = {
  buildProductionBatchesAuditReport,
  computeBatchFormulationPercentages,
  toCanonicalKgOrLtr,
  resolveLineTaxBreakdown,
};
