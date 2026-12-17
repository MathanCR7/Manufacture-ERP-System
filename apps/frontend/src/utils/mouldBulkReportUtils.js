import {
  toNum,
  roundN,
  fmtQty,
  fmtInr,
  fmtSignedInr,
  buildCsvString,
  REPORT_CHART_COLORS,
  PIE_PALETTE,
} from './overallReportUtils.js';

export {
  toNum,
  roundN,
  fmtQty,
  fmtInr,
  fmtSignedInr,
  buildCsvString,
  REPORT_CHART_COLORS,
  PIE_PALETTE,
};

function normMouldTotals(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    count: toNum(src.count),
    masterCount: toNum(src.masterCount),
    runs: toNum(src.runs),
    trays: toNum(src.trays),
    mixMl: toNum(src.mixMl),
    mixLtr: toNum(src.mixLtr),
    wasteMl: toNum(src.wasteMl),
    goodQty: toNum(src.goodQty),
    baseMixCost: toNum(src.baseMixCost),
    flavourCost: toNum(src.flavourCost),
    stickQty: toNum(src.stickQty),
    stickCost: toNum(src.stickCost),
    packingQtyEntry: toNum(src.packingQtyEntry),
    packingQtyBase: toNum(src.packingQtyBase),
    packingCost: toNum(src.packingCost),
    stickAndPackCost: toNum(src.stickAndPackCost || (toNum(src.stickCost) + toNum(src.packingCost))),
    labourCost: toNum(src.labourCost),
    ebCost: toNum(src.ebCost),
    overheadCost: toNum(src.overheadCost),
    matExclTax: toNum(src.matExclTax),
    matTax: toNum(src.matTax),
    matWithTax: toNum(src.matWithTax),
    totalExclTax: toNum(src.totalExclTax),
    totalWithTax: toNum(src.totalWithTax),
    totalCost: toNum(src.totalCost),
    avgUnitCost: toNum(src.avgUnitCost),
    saleExclGst: toNum(src.saleExclGst),
    saleTax: toNum(src.saleTax),
    saleInclGst: toNum(src.saleInclGst),
  };
}

/**
 * Safely normalizes `/api/reports/product-performance` (`/api/reports/mould-bulk`) payload
 * so all KPIs, tables, rankings, charts, inspector modals, and exports render safely.
 */
export function normalizeMouldBulkPayload(payload) {
  const src = payload && typeof payload === 'object' ? payload : {};
  const sum = src.summary && typeof src.summary === 'object' ? src.summary : {};
  const charts = src.charts && typeof src.charts === 'object' ? src.charts : {};

  return {
    generatedAt: src.generatedAt || new Date().toISOString(),
    filterInfo: {
      preset: src.filterInfo?.preset || 'all',
      label: src.filterInfo?.label || 'All Time',
      startDate: src.filterInfo?.startDate || '',
      endDate: src.filterInfo?.endDate || '',
    },
    filterOptions: {
      mouldCodes: Array.isArray(src.filterOptions?.mouldCodes) ? src.filterOptions.mouldCodes : [],
      statuses: Array.isArray(src.filterOptions?.statuses) ? src.filterOptions.statuses : [],
    },
    summary: {
      totalRuns: toNum(sum.totalRuns),
      batchesCount: toNum(sum.batchesCount),
      combinedMixLtr: toNum(sum.combinedMixLtr),
      combinedCost: toNum(sum.combinedCost),
      combinedExclTax: toNum(sum.combinedExclTax),
      combinedTax: toNum(sum.combinedTax),
      combinedWithTax: toNum(sum.combinedWithTax),
      combinedConvCost: toNum(sum.combinedConvCost),
      combinedSaleExclGst: toNum(sum.combinedSaleExclGst),
      combinedSaleTax: toNum(sum.combinedSaleTax),
      combinedSaleInclGst: toNum(sum.combinedSaleInclGst),
      combinedEstProfit: toNum(sum.combinedEstProfit),
      combinedMarginPct: toNum(sum.combinedMarginPct),
      combinedStickQty: toNum(sum.combinedStickQty),
      combinedStickCost: toNum(sum.combinedStickCost),
      combinedPackingQtyEntry: toNum(sum.combinedPackingQtyEntry),
      combinedPackingCost: toNum(sum.combinedPackingCost),
      combinedStickAndPackCost: toNum(sum.combinedStickAndPackCost),
      mouldTotals: normMouldTotals(sum.mouldTotals),
      bulkTotals: normMouldTotals(sum.bulkTotals),
    },
    mouldSummary: Array.isArray(src.mouldSummary) ? src.mouldSummary : [],
    bulkSummary: Array.isArray(src.bulkSummary) ? src.bulkSummary : [],
    topBulkProducts: Array.isArray(src.topBulkProducts) ? src.topBulkProducts : [],
    bulkCategories: Array.isArray(src.bulkCategories) ? src.bulkCategories : [],
    stickAndPackingMaterials: Array.isArray(src.stickAndPackingMaterials) ? src.stickAndPackingMaterials : [],
    stickPackFormatMatrix: Array.isArray(src.stickPackFormatMatrix) ? src.stickPackFormatMatrix : [],
    runs: Array.isArray(src.runs) ? src.runs : [],
    charts: {
      topMouldsRanking: Array.isArray(charts.topMouldsRanking) ? charts.topMouldsRanking : [],
      mouldCostComposition: Array.isArray(charts.mouldCostComposition) ? charts.mouldCostComposition : [],
      mouldVsBulkComparison: Array.isArray(charts.mouldVsBulkComparison) ? charts.mouldVsBulkComparison : [],
      stickPackingChargesByFormat: Array.isArray(charts.stickPackingChargesByFormat) ? charts.stickPackingChargesByFormat : [],
      stickPackingQtyComparison: Array.isArray(charts.stickPackingQtyComparison) ? charts.stickPackingQtyComparison : [],
      topBulkProductsChart: Array.isArray(charts.topBulkProductsChart) ? charts.topBulkProductsChart : [],
      mouldUnitEconomics: Array.isArray(charts.mouldUnitEconomics) ? charts.mouldUnitEconomics : [],
      bulkCategoryComparison: Array.isArray(charts.bulkCategoryComparison) ? charts.bulkCategoryComparison : [],
    },
  };
}

/**
 * Ranks moulds by a chosen leaderboard metric while keeping standby (zero-run) moulds at the bottom.
 */
export function rankMouldsByMetric(moulds = [], metric = 'goodQty') {
  const validMetrics = new Set(['goodQty', 'totalCost', 'mixUsedLtr', 'runsCount', 'saleInclGst', 'stickAndPackingCost']);
  const sortKey = validMetrics.has(metric) ? metric : 'goodQty';

  return [...(Array.isArray(moulds) ? moulds : [])]
    .sort((a, b) => {
      const aActive = toNum(a.runsCount) > 0 ? 1 : 0;
      const bActive = toNum(b.runsCount) > 0 ? 1 : 0;
      if (bActive !== aActive) return bActive - aActive;
      const diff = toNum(b[sortKey]) - toNum(a[sortKey]);
      if (diff !== 0) return diff;
      const qtyDiff = toNum(b.goodQty) - toNum(a.goodQty);
      if (qtyDiff !== 0) return qtyDiff;
      return String(a.mouldCode || '').localeCompare(String(b.mouldCode || ''));
    })
    .map((m, idx) => ({
      ...m,
      dynamicRank: idx + 1,
    }));
}

/**
 * Extracts normalized detail payload for a selected Mould inside MouldBulkInspectorModal.
 */
export function sliceMouldDetailData(mouldRow, allRuns = [], stickPackMatrix = []) {
  if (!mouldRow || typeof mouldRow !== 'object') return null;
  const code = String(mouldRow.mouldCode || '').toUpperCase();
  const runs = (Array.isArray(allRuns) ? allRuns : []).filter(
    (r) => r.isMould && String(r.formatKey || r.mouldCode || '').toUpperCase() === code
  );
  const stickPackLines = (Array.isArray(stickPackMatrix) ? stickPackMatrix : []).filter(
    (sp) => sp.isMould && String(sp.formatKey || '').toUpperCase() === code
  );
  const products = Array.isArray(mouldRow.productsBreakdown) ? mouldRow.productsBreakdown : [];
  const batches = Array.isArray(mouldRow.batchHistory) ? mouldRow.batchHistory : [];

  return {
    type: 'MOULD',
    code,
    title: mouldRow.mouldName || code,
    subtitle: `${mouldRow.mouldCategory || 'Standard Mould'} · ${toNum(mouldRow.capacityMl)} ml × ${toNum(mouldRow.cavities, 1)} cavities = ${toNum(mouldRow.nominalTrayMl)} ml/tray`,
    specs: {
      setsInPlant: toNum(mouldRow.setsInPlant),
      machineType: mouldRow.machineType || 'Brine Tank Line',
      linkedRmSpec: mouldRow.linkedRmSpec || '—',
      status: mouldRow.status || 'ACTIVE',
      trays: toNum(mouldRow.trays),
      plannedQty: toNum(mouldRow.plannedQty),
      rejectQty: toNum(mouldRow.rejectQty),
      efficiencyPct: toNum(mouldRow.efficiencyPct),
      wasteMl: toNum(mouldRow.wasteMl),
      wastePct: toNum(mouldRow.wastePct),
    },
    metrics: {
      runsCount: toNum(mouldRow.runsCount),
      batchesCount: toNum(mouldRow.batchesCount),
      productsCount: toNum(mouldRow.productsCount),
      mixUsedLtr: toNum(mouldRow.mixUsedLtr),
      goodQty: toNum(mouldRow.goodQty),
      uom: 'pcs',
      avgUnitCost: toNum(mouldRow.avgUnitCost),
      costPerLiterMix: toNum(mouldRow.costPerLiterMix),
      baseMixCost: toNum(mouldRow.baseMixCost),
      flavourCost: toNum(mouldRow.flavourCost),
      stickQty: toNum(mouldRow.stickQty),
      stickCost: toNum(mouldRow.stickCost),
      stickCostPerPc: toNum(mouldRow.stickCostPerPc),
      packingQtyEntry: toNum(mouldRow.packingQtyEntry),
      packingQtyBase: toNum(mouldRow.packingQtyBase),
      packingCost: toNum(mouldRow.packingCost),
      packingCostPerPc: toNum(mouldRow.packingCostPerPc),
      stickAndPackingCost: toNum(mouldRow.stickAndPackingCost),
      labourCost: toNum(mouldRow.labourCost),
      ebCost: toNum(mouldRow.ebCost),
      overheadCost: toNum(mouldRow.overheadCost),
      totalExclTax: toNum(mouldRow.totalExclTax),
      matTax: toNum(mouldRow.matTax),
      totalWithTax: toNum(mouldRow.totalWithTax),
      totalCost: toNum(mouldRow.totalCost),
      saleExclGst: toNum(mouldRow.saleExclGst),
      saleTax: toNum(mouldRow.saleTax),
      saleInclGst: toNum(mouldRow.saleInclGst),
      estProfit: toNum(mouldRow.estProfit),
      estMarginPct: toNum(mouldRow.estMarginPct),
      stickMaterialsLabel: mouldRow.stickMaterialsLabel || '—',
      packingMaterialsLabel: mouldRow.packingMaterialsLabel || '—',
    },
    products,
    batches,
    stickPackLines,
    runs,
  };
}

/**
 * Extracts normalized detail payload for a selected Bulk format inside MouldBulkInspectorModal.
 */
export function sliceBulkDetailData(bulkRow, allRuns = [], topBulkProducts = [], stickPackMatrix = []) {
  if (!bulkRow || typeof bulkRow !== 'object') return null;
  const key = String(bulkRow.id || '').toUpperCase();
  const code = String(bulkRow.bulkCode || bulkRow.id || '').toUpperCase();

  const runs = (Array.isArray(allRuns) ? allRuns : []).filter(
    (r) => !r.isMould && String(r.formatKey || '').toUpperCase() === key
  );
  const stickPackLines = (Array.isArray(stickPackMatrix) ? stickPackMatrix : []).filter(
    (sp) => !sp.isMould && String(sp.formatKey || '').toUpperCase() === key
  );
  const products = (Array.isArray(topBulkProducts) ? topBulkProducts : [])
    .filter((p) => String(p.bulkCode || '').toUpperCase() === code)
    .map((p) => ({
      ...p,
      productCode: p.code,
      productName: p.name,
      trays: 0,
      stickCost: 0,
    }));

  const batchMap = new Map();
  for (const r of runs) {
    if (!batchMap.has(r.referenceNo)) {
      batchMap.set(r.referenceNo, {
        id: `${key}::${r.referenceNo}`,
        batchId: r.batchId,
        referenceNo: r.referenceNo,
        baseName: r.baseName,
        startDate: r.productionDate,
        runsCount: 0,
        trays: 0,
        mixLtr: 0,
        goodQty: 0,
        stickCost: 0,
        packingCost: 0,
        totalCost: 0,
      });
    }
    const b = batchMap.get(r.referenceNo);
    b.runsCount += 1;
    b.mixLtr = roundN(b.mixLtr + toNum(r.mixLtr), 2);
    b.goodQty = roundN(b.goodQty + toNum(r.goodQty), 4);
    b.packingCost = roundN(b.packingCost + toNum(r.packingCost), 2);
    b.totalCost = roundN(b.totalCost + toNum(r.totalCost), 2);
  }

  return {
    type: 'BULK',
    code,
    title: bulkRow.bulkName || code,
    subtitle: `${bulkRow.uom || 'Unit'} Format · Nominal ${toNum(bulkRow.packSizeMl)} ml mix per output unit`,
    specs: {
      setsInPlant: 0,
      machineType: 'Bulk Filling / Cold Storage',
      linkedRmSpec: bulkRow.packingMaterialsLabel || 'Direct / No Box',
      status: 'ACTIVE',
      trays: 0,
      plannedQty: toNum(bulkRow.plannedQty),
      rejectQty: 0,
      efficiencyPct: toNum(bulkRow.plannedQty) > 0 ? roundN((toNum(bulkRow.goodQty) / toNum(bulkRow.plannedQty)) * 100, 2) : 100,
      wasteMl: toNum(bulkRow.wasteMl),
      wastePct: toNum(bulkRow.wastePct),
    },
    metrics: {
      runsCount: toNum(bulkRow.runsCount),
      batchesCount: toNum(bulkRow.batchesCount),
      productsCount: toNum(bulkRow.productsCount),
      mixUsedLtr: toNum(bulkRow.mixUsedLtr),
      goodQty: toNum(bulkRow.goodQty),
      uom: bulkRow.uom || 'Gallon',
      avgUnitCost: toNum(bulkRow.avgUnitCost),
      costPerLiterMix: toNum(bulkRow.costPerLiterMix),
      baseMixCost: toNum(bulkRow.baseMixCost),
      flavourCost: toNum(bulkRow.flavourCost),
      stickQty: 0,
      stickCost: 0,
      stickCostPerPc: 0,
      packingQtyEntry: toNum(bulkRow.packingQtyEntry),
      packingQtyBase: toNum(bulkRow.packingQtyBase),
      packingCost: toNum(bulkRow.packingCost),
      packingCostPerPc: toNum(bulkRow.goodQty) > 0 ? roundN(toNum(bulkRow.packingCost) / toNum(bulkRow.goodQty), 4) : 0,
      stickAndPackingCost: toNum(bulkRow.packingCost),
      labourCost: toNum(bulkRow.labourCost),
      ebCost: toNum(bulkRow.ebCost),
      overheadCost: toNum(bulkRow.overheadCost),
      totalExclTax: toNum(bulkRow.totalExclTax),
      matTax: toNum(bulkRow.matTax),
      totalWithTax: toNum(bulkRow.totalWithTax),
      totalCost: toNum(bulkRow.totalCost),
      saleExclGst: toNum(bulkRow.saleExclGst),
      saleTax: toNum(bulkRow.saleTax),
      saleInclGst: toNum(bulkRow.saleInclGst),
      estProfit: toNum(bulkRow.estProfit),
      estMarginPct: toNum(bulkRow.estMarginPct),
      stickMaterialsLabel: 'None (Bulk Line)',
      packingMaterialsLabel: bulkRow.packingMaterialsLabel || 'Direct / No Box',
    },
    products,
    batches: [...batchMap.values()],
    stickPackLines,
    runs,
  };
}

/**
 * Shapes all normalized sections into multi-sheet Excel workbooks for full download.
 */
export function buildMouldBulkExportSheets(rawReport) {
  const rep = normalizeMouldBulkPayload(rawReport);
  const { summary, mouldSummary, bulkSummary, topBulkProducts, stickAndPackingMaterials, runs } = rep;

  const summaryRows = [
    { Section: 'Combined Production', Runs: summary.totalRuns, Mix_Ltr: summary.combinedMixLtr, Booked_Cost: summary.combinedCost, Excl_Tax: summary.combinedExclTax, RM_GST: summary.combinedTax, With_Tax: summary.combinedWithTax, Sale_Incl_GST: summary.combinedSaleInclGst, Est_Margin: summary.combinedEstProfit },
    { Section: 'Mould Lines Total', Runs: summary.mouldTotals.runs, Mix_Ltr: summary.mouldTotals.mixLtr, Booked_Cost: summary.mouldTotals.totalCost, Excl_Tax: summary.mouldTotals.totalExclTax, RM_GST: summary.mouldTotals.matTax, With_Tax: summary.mouldTotals.totalWithTax, Sale_Incl_GST: summary.mouldTotals.saleInclGst, Est_Margin: roundN(summary.mouldTotals.saleExclGst - summary.mouldTotals.totalCost, 2) },
    { Section: 'Bulk Lines Total', Runs: summary.bulkTotals.runs, Mix_Ltr: summary.bulkTotals.mixLtr, Booked_Cost: summary.bulkTotals.totalCost, Excl_Tax: summary.bulkTotals.totalExclTax, RM_GST: summary.bulkTotals.matTax, With_Tax: summary.bulkTotals.totalWithTax, Sale_Incl_GST: summary.bulkTotals.saleInclGst, Est_Margin: roundN(summary.bulkTotals.saleExclGst - summary.bulkTotals.totalCost, 2) },
  ];

  const mouldRows = mouldSummary.map((m) => ({
    Rank: m.rank,
    Mould_Code: m.mouldCode,
    Mould_Name: m.mouldName,
    Category: m.mouldCategory,
    Capacity_ml: m.capacityMl,
    Cavities: m.cavities,
    Status: m.status,
    Batches: m.batchesCount,
    Runs: m.runsCount,
    Products: m.productsCount,
    Trays: m.trays,
    Mix_Used_Ltr: m.mixUsedLtr,
    Waste_ml: m.wasteMl,
    Waste_Pct: m.wastePct,
    Planned_Qty: m.plannedQty,
    Good_Qty_Pcs: m.goodQty,
    Base_Mix_Cost: m.baseMixCost,
    Flavour_Cost: m.flavourCost,
    Stick_Qty_Nos: m.stickQty,
    Stick_Cost: m.stickCost,
    Packing_Entry_Qty: m.packingQtyEntry,
    Packing_Base_Kg: m.packingQtyBase,
    Packing_Cost: m.packingCost,
    Labour_Cost: m.labourCost,
    EB_Cost: m.ebCost,
    Cost_Excl_Tax: m.totalExclTax,
    RM_GST_Tax: m.matTax,
    Cost_With_Tax: m.totalWithTax,
    Booked_Total_Cost: m.totalCost,
    Cost_Per_Pc: m.avgUnitCost,
    Cost_Per_Ltr_Mix: m.costPerLiterMix,
    Sale_Excl_GST: m.saleExclGst,
    Sale_Incl_GST: m.saleInclGst,
    Est_Margin: m.estProfit,
    Margin_Pct: m.estMarginPct,
  }));

  const bulkFormatRows = bulkSummary.map((b) => ({
    Rank: b.rank,
    Bulk_Code: b.bulkCode,
    Bulk_Format: b.bulkName,
    UOM: b.uom,
    Batches: b.batchesCount,
    Runs: b.runsCount,
    SKUs: b.productsCount,
    Mix_Used_Ltr: b.mixUsedLtr,
    Waste_ml: b.wasteMl,
    Good_Output_Qty: b.goodQty,
    Base_Mix_Cost: b.baseMixCost,
    Flavour_Cost: b.flavourCost,
    Packing_Qty: b.packingQtyEntry,
    Packing_Cost: b.packingCost,
    Labour_Cost: b.labourCost,
    EB_Cost: b.ebCost,
    Cost_Excl_Tax: b.totalExclTax,
    RM_GST_Tax: b.matTax,
    Cost_With_Tax: b.totalWithTax,
    Booked_Total_Cost: b.totalCost,
    Avg_Unit_Cost: b.avgUnitCost,
    Cost_Per_Ltr_Mix: b.costPerLiterMix,
    Sale_Incl_GST: b.saleInclGst,
    Est_Margin: b.estProfit,
  }));

  const topBulkRows = topBulkProducts.map((p) => ({
    Rank: p.rank,
    SKU_Code: p.code,
    Product_Name: p.name,
    Category: p.category,
    Bulk_Format: p.bulkCode,
    UOM: p.uom,
    Batches: p.batchesCount,
    Runs: p.runsCount,
    Mix_Used_Ltr: p.mixLtr,
    Good_Output_Qty: p.goodQty,
    Base_Mix_Cost: p.baseMixCost,
    Flavour_Cost: p.flavourCost,
    Packing_Qty: p.packingQty,
    Packing_Cost: p.packingCost,
    Labour_Cost: p.labourCost,
    EB_Cost: p.ebCost,
    Total_Cost: p.totalCost,
    Cost_Per_Unit: p.unitCost,
    Sale_Incl_GST: p.saleInclGst,
    Est_Margin: p.estProfit,
    Remaining_Stock: p.lotRemainingQty,
  }));

  const stickPackRows = stickAndPackingMaterials.map((sp) => ({
    RM_Code: sp.rmCode,
    Material_Name: sp.rmName,
    Role: sp.roleType,
    Entry_UOM: sp.entryUom,
    Entry_Qty: sp.entryQty,
    Base_UOM: sp.baseUom,
    Base_Qty: sp.baseQty,
    Output_Qty_Produced: sp.outputQtyProduced,
    Variance_Qty: sp.varianceQty,
    Runs: sp.runsCount,
    Avg_Rate_Entry: sp.avgUnitRateEntry,
    Avg_Rate_Base: sp.avgUnitRateBase,
    Cost_Excl_Tax: sp.exclTax,
    GST_Tax: sp.tax,
    Cost_With_Tax: sp.withTax,
    Booked_Cost: sp.bookedCost,
    Formats_Used: sp.formatsUsed,
    Lots_Used: sp.lotsUsed,
  }));

  const runRows = runs.map((r) => ({
    Date: r.productionDate,
    Batch_Ref: r.referenceNo,
    Day: r.dayNo,
    Mode: r.mode,
    Format_Code: r.mouldCode,
    Format_Name: r.mouldName,
    Product_Code: r.productCode,
    Product_Name: r.productName,
    Category: r.category,
    Product_Batch_No: r.productBatchNo,
    Trays: r.trays,
    Mix_Used_Ltr: r.mixLtr,
    Waste_ml: r.wasteMl,
    Good_Qty: r.goodQty,
    UOM: r.uom,
    Base_Mix_Cost: r.baseMixCost,
    Flavour_Cost: r.flavourCost,
    Stick_Qty: r.stickQty,
    Stick_Cost: r.stickCost,
    Packing_Qty: r.packingQtyEntry,
    Packing_Base_Qty: r.packingQtyBase,
    Packing_Cost: r.packingCost,
    Labour_Cost: r.labourCost,
    EB_Cost: r.ebCost,
    Mat_Excl_Tax: r.matExclTax,
    Mat_GST_Tax: r.matTax,
    Total_Cost: r.totalCost,
    Unit_Cost: r.unitCost,
    Sale_Incl_GST: r.saleInclGst,
    Est_Margin: r.estMargin,
  }));

  const mouldProductRows = [];
  for (const m of mouldSummary) {
    for (const mp of m.productsBreakdown || []) {
      mouldProductRows.push({
        Mould_Code: m.mouldCode,
        Mould_Name: m.mouldName,
        Product_Code: mp.productCode,
        Product_Name: mp.productName,
        Category: mp.category,
        Runs: mp.runsCount,
        Trays: mp.trays,
        Mix_Used_Ltr: mp.mixLtr,
        Good_Qty_Pcs: mp.goodQty,
        Unit_Cost: mp.unitCost,
        Base_Mix_Cost: mp.baseMixCost,
        Flavour_Cost: mp.flavourCost,
        Stick_Cost: mp.stickCost,
        Packing_Cost: mp.packingCost,
        Labour_Cost: mp.labourCost,
        Total_Cost: mp.totalCost,
        Sale_Incl_GST: mp.saleInclGst,
      });
    }
  }

  return [
    { name: 'Summary_Overview', rows: summaryRows },
    { name: 'Mould_Wise_Report', rows: mouldRows },
    { name: 'Mould_Product_Matrix', rows: mouldProductRows },
    { name: 'Bulk_Wise_Report', rows: bulkFormatRows },
    { name: 'Top_Bulk_Products', rows: topBulkRows },
    { name: 'Stick_And_Packing', rows: stickPackRows },
    { name: 'All_Production_Runs', rows: runRows },
  ];
}
