const toSafeNum = (val) => {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Resolve clean live hero KPI numbers for DashboardPage's top 4 summary cards
 * without any hardcoded placeholder constants.
 */
export function resolveDashboardHeroMetrics(rmData = null, fgData = null, overviewData = null) {
  const rm = rmData && typeof rmData === 'object' ? rmData : {};
  const fg = fgData && typeof fgData === 'object' ? fgData : {};
  const po = overviewData?.enterpriseMetrics?.purchaseOrders;

  const rmAvailableQty = toSafeNum(rm.totalAvailableStock ?? rm.totalRmStockQty ?? 0);
  const rmValuation = toSafeNum(rm.totalRmValuation ?? 0);
  const rmCatalogCount = toSafeNum(rm.totalRawMaterials ?? overviewData?.enterpriseMetrics?.rawMaterials?.totalCount ?? 0);
  const rmTotalStock = toSafeNum(rm.totalStockEver ?? rm.totalCurrentStock ?? 0);
  const poFallbackSum = po ? (toSafeNum(po.paidAmount) + toSafeNum(po.unpaidAmount)) : 0;
  const rmTotalPoAmount = toSafeNum(rm.totalPoAmount ?? poFallbackSum);
  const rmPeriodIn = toSafeNum(rm.totalPeriodIn ?? 0);
  const rmPeriodOut = toSafeNum(rm.totalPeriodOut ?? 0);
  const rmInProgress = toSafeNum(rm.totalInProgressStock ?? 0);

  const fgAvailableStock = toSafeNum(fg.totalFinishedGoodsStock ?? 0);
  const fgColdRoomCartons = toSafeNum(fg.coldRoomCartons ?? 0);
  const fgDirectToStockCount = toSafeNum(fg.directToStockCount ?? 0);
  const fgQcHoldCount = toSafeNum(fg.qcHoldCount ?? 0);
  const fgProduced = toSafeNum(fg.totalProduced ?? 0);
  const fgSales = toSafeNum(fg.totalSales ?? 0);
  const fgReturns = toSafeNum(fg.totalReturns ?? 0);

  return {
    rmAvailableQty,
    rmValuation,
    rmValuationLakhs: (rmValuation / 100000).toFixed(2),
    rmCatalogCount,
    rmTotalStock,
    rmTotalPoAmount,
    rmPeriodIn,
    rmPeriodOut,
    rmInProgress,
    fgAvailableStock,
    fgColdRoomCartons,
    fgDirectToStockCount,
    fgQcHoldCount,
    fgProduced,
    fgSales,
    fgReturns,
  };
}
