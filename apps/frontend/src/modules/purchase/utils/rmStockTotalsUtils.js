import { formatFullINR } from './poListUtils.js';

export { formatFullINR };

function roundTo(val, decimals = 4) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return 0;
  const factor = 10 ** decimals;
  return Math.round(num * factor) / factor;
}

/**
 * Format page-level summed quantities consistently (up to 3 decimals by default).
 */
export function formatPageQty(value, maxDecimals = 3) {
  const num = Number(value || 0);
  const safe = Number.isFinite(num) ? num : 0;
  return safe.toLocaleString('en-IN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

/**
 * Compute page-wise totals for /rm/stock (paginatedStock).
 */
export function computeRmStockPageTotals(rows = []) {
  const acc = {
    count: 0,
    totalQty: 0,
    availableQty: 0,
    wipQty: 0,
    valueWithTax: 0,
    valueWithoutTax: 0,
    taxValue: 0,
    availableValueWithTax: 0,
    availableValueWithoutTax: 0,
    lowStockCount: 0,
    valuedCount: 0,
  };

  for (const item of rows) {
    if (!item) continue;
    acc.count += 1;

    const totalQty = Number(item.currentStock ?? item.stock ?? item.availableQuantity ?? 0) || 0;
    const availableQty = Number(item.availableQuantity || 0) || 0;
    const wipQty =
      item.inProgressStock !== undefined && item.inProgressStock !== null
        ? Number(item.inProgressStock || 0)
        : Math.max(0, totalQty - availableQty);

    acc.totalQty += totalQty;
    acc.availableQty += availableQty;
    acc.wipQty += Math.max(0, wipQty);

    if (availableQty <= Number(item.alertLevel || 0)) {
      acc.lowStockCount += 1;
    }

    if (item.hasPo) {
      acc.valuedCount += 1;
      const valWithTax = Number(item.valueWithTax || 0) || 0;
      const valWithoutTax = Number(item.valueWithoutTax || 0) || 0;
      const taxVal = Number(item.taxValue || 0) || 0;

      const avlWithTax =
        item.availableValueWithTax !== undefined && item.availableValueWithTax !== null
          ? Number(item.availableValueWithTax || 0)
          : totalQty > 0
            ? valWithTax * (availableQty / totalQty)
            : 0;
      const avlWithoutTax =
        item.availableValueWithoutTax !== undefined && item.availableValueWithoutTax !== null
          ? Number(item.availableValueWithoutTax || 0)
          : totalQty > 0
            ? valWithoutTax * (availableQty / totalQty)
            : 0;

      acc.valueWithTax += valWithTax;
      acc.valueWithoutTax += valWithoutTax;
      acc.taxValue += taxVal;
      acc.availableValueWithTax += avlWithTax;
      acc.availableValueWithoutTax += avlWithoutTax;
    }
  }

  return {
    count: acc.count,
    totalQty: roundTo(acc.totalQty, 4),
    availableQty: roundTo(acc.availableQty, 4),
    wipQty: roundTo(acc.wipQty, 4),
    valueWithTax: roundTo(acc.valueWithTax, 2),
    valueWithoutTax: roundTo(acc.valueWithoutTax, 2),
    taxValue: roundTo(acc.taxValue, 2),
    availableValueWithTax: roundTo(acc.availableValueWithTax, 2),
    availableValueWithoutTax: roundTo(acc.availableValueWithoutTax, 2),
    lowStockCount: acc.lowStockCount,
    valuedCount: acc.valuedCount,
  };
}

/**
 * Resolve FIFO-backed OUT STK Amount (Consumed, incl. tax) and Available Amount (Free stock, incl. tax),
 * matching the Valuation popover breakdown on /rm/stock/in-out.
 */
export function resolveRmOutAndAvailableAmounts(mat) {
  if (!mat) return { outAmount: 0, availableAmount: 0 };
  const bd = mat.valuationBreakdown;

  const curStock = Number(mat.currentStock || 0) || 0;
  const wipStock = Number(mat.inProgressStock || 0) || 0;
  const availStock =
    mat.availableStock !== undefined && mat.availableStock !== null
      ? Number(mat.availableStock || 0) || 0
      : Math.max(0, curStock - wipStock);
  const valIncl = Number(
    mat.valueWithTax !== undefined && mat.valueWithTax !== null
      ? mat.valueWithTax
      : mat.valuation || 0
  ) || 0;
  const rateIncl = Number(mat.rateWithTax || mat.ratePerUnit || 0) || 0;
  const outQty = Number(mat.periodOutQty || mat.lifetimeOut || 0) || 0;

  const outAmount =
    bd?.consumed?.total !== undefined && bd?.consumed?.total !== null
      ? roundTo(bd.consumed.total, 2)
      : roundTo(outQty * rateIncl, 2);

  const availableAmount =
    bd?.available?.total !== undefined && bd?.available?.total !== null
      ? roundTo(bd.available.total, 2)
      : roundTo(curStock > 0 ? valIncl * Math.min(1, availStock / curStock) : 0, 2);

  return { outAmount, availableAmount };
}

/**
 * Compute page-wise totals for /rm/stock/in-out Material Summary and Date Matrix views.
 */
export function computeRmInOutMaterialPageTotals(rows = []) {
  const acc = {
    count: 0,
    totalQty: 0,
    availableQty: 0,
    wipQty: 0,
    inQty: 0,
    outQty: 0,
    netQty: 0,
    outAmount: 0,
    availableAmount: 0,
    valuation: 0,
    wipMaterialCount: 0,
    rejectedCount: 0,
  };

  for (const mat of rows) {
    if (!mat) continue;
    acc.count += 1;

    const totalQty = Number(mat.currentStock || 0) || 0;
    const wipQty = Number(mat.inProgressStock || 0) || 0;
    const availableQty =
      mat.availableStock !== undefined && mat.availableStock !== null
        ? Number(mat.availableStock || 0)
        : Math.max(0, totalQty - wipQty);
    const inQty = Number(mat.periodInQty || 0) || 0;
    const outQty = Number(mat.periodOutQty || 0) || 0;
    const netQty =
      mat.netMovement !== undefined && mat.netMovement !== null
        ? Number(mat.netMovement || 0)
        : inQty - outQty;
    const { outAmount, availableAmount } = resolveRmOutAndAvailableAmounts(mat);

    acc.totalQty += totalQty;
    acc.availableQty += availableQty;
    acc.wipQty += Math.max(0, wipQty);
    acc.inQty += inQty;
    acc.outQty += outQty;
    acc.netQty += netQty;
    acc.outAmount += outAmount;
    acc.availableAmount += availableAmount;
    acc.valuation += Number(mat.valuation || 0) || 0;

    if (wipQty > 0) acc.wipMaterialCount += 1;
    if (mat.hasLabRejection || mat.labStatus === 'LAB_REJECTED') {
      acc.rejectedCount += 1;
    }
  }

  return {
    count: acc.count,
    totalQty: roundTo(acc.totalQty, 4),
    availableQty: roundTo(acc.availableQty, 4),
    wipQty: roundTo(acc.wipQty, 4),
    inQty: roundTo(acc.inQty, 4),
    outQty: roundTo(acc.outQty, 4),
    netQty: roundTo(acc.netQty, 4),
    outAmount: roundTo(acc.outAmount, 2),
    availableAmount: roundTo(acc.availableAmount, 2),
    valuation: roundTo(acc.valuation, 2),
    wipMaterialCount: acc.wipMaterialCount,
    rejectedCount: acc.rejectedCount,
  };
}

/**
 * Compute page-wise per-date IN / OUT / WIP totals for /rm/stock/in-out Date Matrix columns.
 */
export function computeRmMatrixDatePageTotals(
  rows = [],
  matrixData = {},
  matrixDates = [],
  movementFilter = 'ALL'
) {
  const byDate = {};
  for (const dStr of matrixDates) {
    let inQty = 0;
    let outQty = 0;
    let wipQty = 0;

    for (const mat of rows) {
      if (!mat) continue;
      const cell = matrixData?.[mat.id]?.[dStr];
      if (!cell) continue;
      if (movementFilter !== 'OUT_ONLY' && movementFilter !== 'IN_PROGRESS') {
        inQty += Number(cell.inQty || 0) || 0;
      }
      if (movementFilter !== 'IN_ONLY' && movementFilter !== 'IN_PROGRESS') {
        outQty += Number(cell.outQty || 0) || 0;
      }
      if (movementFilter !== 'IN_ONLY' && movementFilter !== 'OUT_ONLY') {
        wipQty += Number(cell.wipQty || 0) || 0;
      }
    }

    byDate[dStr] = {
      inQty: roundTo(inQty, 4),
      outQty: roundTo(outQty, 4),
      wipQty: roundTo(wipQty, 4),
    };
  }
  return byDate;
}

/**
 * Compute page-wise totals for /rm/stock/in-out Transaction Stream view.
 */
export function computeRmTransactionStreamPageTotals(txs = []) {
  const acc = {
    count: 0,
    inQty: 0,
    outQty: 0,
    wipQty: 0,
    inAmount: 0,
    outAmount: 0,
    wipAmount: 0,
    totalAmount: 0,
    inCount: 0,
    outCount: 0,
    wipCount: 0,
    rejectedCount: 0,
  };

  for (const tx of txs) {
    if (!tx) continue;
    acc.count += 1;

    const qty = Number(tx.quantity || 0) || 0;
    const amt = Number(tx.amount || 0) || 0;
    const isIn = tx.flow === 'IN';
    const isInProgress = Boolean(
      tx.isInProgress || tx.flow === 'IN_PROGRESS' || tx.batchStatus === 'IN_PROGRESS'
    );
    const isRejected = Boolean(
      tx.isLabRejected || String(tx.labStatus || '').includes('REJECT')
    );

    acc.totalAmount += amt;
    if (isRejected) acc.rejectedCount += 1;

    if (isIn) {
      acc.inQty += qty;
      acc.inAmount += amt;
      acc.inCount += 1;
    } else if (isInProgress) {
      acc.wipQty += qty;
      acc.wipAmount += amt;
      acc.wipCount += 1;
    } else {
      acc.outQty += qty;
      acc.outAmount += amt;
      acc.outCount += 1;
    }
  }

  return {
    count: acc.count,
    inQty: roundTo(acc.inQty, 4),
    outQty: roundTo(acc.outQty, 4),
    wipQty: roundTo(acc.wipQty, 4),
    inAmount: roundTo(acc.inAmount, 2),
    outAmount: roundTo(acc.outAmount, 2),
    wipAmount: roundTo(acc.wipAmount, 2),
    totalAmount: roundTo(acc.totalAmount, 2),
    inCount: acc.inCount,
    outCount: acc.outCount,
    wipCount: acc.wipCount,
    rejectedCount: acc.rejectedCount,
  };
}
