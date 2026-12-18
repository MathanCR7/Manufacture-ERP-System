import { fuzzyMatch } from '../../../utils/fuzzySearch.js';

/**
 * Formats a Date or ISO timestamp into DD-MM-YYYY for Date-Wise Matrix column keys.
 */
export function formatDateKey(dateVal) {
  if (!dateVal) return '';
  const d = new Date(dateVal);
  if (Number.isNaN(d.getTime())) return '';
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
}

/**
 * Converts a DD-MM-YYYY key into a numeric timestamp for chronological sorting.
 */
export function parseDateKeyToTime(dateKey) {
  if (!dateKey || typeof dateKey !== 'string') return 0;
  const parts = dateKey.split('-');
  if (parts.length !== 3) return 0;
  const [dd, mm, yyyy] = parts.map(Number);
  if (!dd || !mm || !yyyy) return 0;
  return new Date(yyyy, mm - 1, dd).getTime();
}

/**
 * Formats numbers cleanly matching RM IN-OUT precision (exact unrounded decimals up to 4 places).
 */
export function formatQty(val, decimals = 4) {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '0';
  return num.toLocaleString('en-IN', { maximumFractionDigits: decimals });
}

/**
 * Builds searchable targets for one finished product row on /products/stock.
 */
export function getProductInOutSearchTargets(prod) {
  if (!prod) return [];
  const waitingRefs = Array.isArray(prod.waitingOrders)
    ? prod.waitingOrders.flatMap((w) => [w.docNo, w.partyName, w.orderType, w.orderStatus])
    : [];
  const txRefs = Array.isArray(prod.transactions)
    ? prod.transactions.flatMap((t) => [t.docNo, t.referenceNo, t.batchNo, t.partyName])
    : [];
  return [
    prod.code,
    prod.name,
    prod.category,
    prod.subcategory,
    prod.uom,
    prod.hsnCode,
    prod.lastIn?.ref,
    prod.lastOut?.ref,
    prod.lastOut?.party,
    ...waitingRefs,
    ...txRefs,
  ].filter(Boolean);
}

/**
 * Filters & sorts finished product rows for both Date-Wise Matrix and Product Summary views.
 */
export function filterAndSortProductInOutRows(products = [], opts = {}) {
  const {
    searchTerm = '',
    categoryFilter = 'ALL',
    subcategoryFilter = 'ALL',
    productCodeFilter = 'ALL',
    movementFilter = 'ALL',
    sortBy = 'code_asc',
  } = opts;

  const list = (Array.isArray(products) ? products : []).filter((p) => {
    const cat = p.category || 'Uncategorised';
    const sub = p.subcategory || '-';

    if (categoryFilter !== 'ALL' && cat !== categoryFilter) return false;
    if (subcategoryFilter !== 'ALL' && sub !== subcategoryFilter) return false;
    if (productCodeFilter !== 'ALL' && p.code !== productCodeFilter) return false;

    if (movementFilter === 'IN_ONLY' && !(Number(p.periodInQty || 0) > 0)) return false;
    if (movementFilter === 'OUT_ONLY' && !(Number(p.periodOutQty || 0) > 0)) return false;
    if (movementFilter === 'WAITING_LIST' && !(Number(p.waitingQty || 0) > 0)) return false;
    if (movementFilter === 'AVAILABLE' && !(Number(p.availableStock || 0) > 0)) return false;
    if (
      movementFilter === 'WITH_MOVEMENT' &&
      !(Number(p.periodInQty || 0) > 0 || Number(p.periodOutQty || 0) > 0 || Number(p.waitingQty || 0) > 0)
    ) {
      return false;
    }
    if (movementFilter === 'LOW_CRITICAL' && p.status !== 'Low' && p.status !== 'Critical') return false;
    if (movementFilter === 'SHORTFALL' && !(Number(p.shortfallQty || 0) > 0)) return false;
    if (
      movementFilter === 'DEVIATION' &&
      !p.hasStockDeviation &&
      !p.hasMovementDeviation &&
      !(Math.abs(Number(p.stockDeviation || 0)) > 0.001)
    ) {
      return false;
    }

    if (searchTerm && searchTerm.trim()) {
      return fuzzyMatch(getProductInOutSearchTargets(p), searchTerm);
    }
    return true;
  });

  const sorted = [...list];
  sorted.sort((a, b) => {
    switch (sortBy) {
      case 'code_asc':
        return (a.code || '').localeCompare(b.code || '', undefined, { numeric: true, sensitivity: 'base' });
      case 'code_desc':
        return (b.code || '').localeCompare(a.code || '', undefined, { numeric: true, sensitivity: 'base' });
      case 'name_asc':
        return (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' });
      case 'name_desc':
        return (b.name || '').localeCompare(a.name || '', undefined, { sensitivity: 'base' });
      case 'category_asc': {
        const cmp = (a.category || '').localeCompare(b.category || '', undefined, { sensitivity: 'base' });
        return cmp !== 0 ? cmp : (a.subcategory || '').localeCompare(b.subcategory || '', undefined, { sensitivity: 'base' });
      }
      case 'category_desc': {
        const cmp = (b.category || '').localeCompare(a.category || '', undefined, { sensitivity: 'base' });
        return cmp !== 0 ? cmp : (b.subcategory || '').localeCompare(a.subcategory || '', undefined, { sensitivity: 'base' });
      }
      case 'health_desc':
      case 'health_asc': {
        const rank = (st) => {
          const s = String(st || '').toLowerCase();
          if (s === 'critical') return 3;
          if (s === 'low') return 2;
          return 1;
        };
        const diff = rank(b.status) - rank(a.status);
        return sortBy === 'health_desc' ? diff : -diff;
      }
      case 'stock_desc':
        return Number(b.currentStock || 0) - Number(a.currentStock || 0);
      case 'stock_asc':
        return Number(a.currentStock || 0) - Number(b.currentStock || 0);
      case 'available_desc':
        return Number(b.availableStock || 0) - Number(a.availableStock || 0);
      case 'available_asc':
        return Number(a.availableStock || 0) - Number(b.availableStock || 0);
      case 'waiting_desc':
        return Number(b.waitingQty || 0) - Number(a.waitingQty || 0);
      case 'waiting_asc':
        return Number(a.waitingQty || 0) - Number(b.waitingQty || 0);
      case 'in_desc':
        return Number(b.periodInQty || 0) - Number(a.periodInQty || 0);
      case 'in_asc':
        return Number(a.periodInQty || 0) - Number(b.periodInQty || 0);
      case 'out_desc':
        return Number(b.periodOutQty || 0) - Number(a.periodOutQty || 0);
      case 'out_asc':
        return Number(a.periodOutQty || 0) - Number(b.periodOutQty || 0);
      case 'valuation_desc':
        return Number(b.valuation || 0) - Number(a.valuation || 0);
      case 'valuation_asc':
        return Number(a.valuation || 0) - Number(b.valuation || 0);
      case 'rate_desc':
        return Number(b.salePrice || 0) - Number(a.salePrice || 0);
      case 'rate_asc':
        return Number(a.salePrice || 0) - Number(b.salePrice || 0);
      case 'deviation_desc':
        return Math.abs(Number(b.stockDeviation || 0)) - Math.abs(Number(a.stockDeviation || 0));
      default:
        return 0;
    }
  });

  return sorted;
}

/**
 * Filters & sorts individual transactions for Detailed Transaction Stream view.
 */
export function filterAndSortProductTransactions(transactions = [], opts = {}) {
  const {
    searchTerm = '',
    categoryFilter = 'ALL',
    subcategoryFilter = 'ALL',
    productCodeFilter = 'ALL',
    movementFilter = 'ALL',
    sortBy = 'date_desc',
  } = opts;

  const list = (Array.isArray(transactions) ? transactions : []).filter((tx) => {
    const cat = tx.category || 'Uncategorised';
    const sub = tx.subcategory || '-';

    if (categoryFilter !== 'ALL' && cat !== categoryFilter) return false;
    if (subcategoryFilter !== 'ALL' && sub !== subcategoryFilter) return false;
    if (productCodeFilter !== 'ALL' && tx.productCode !== productCodeFilter) return false;

    if (movementFilter === 'IN_ONLY' && tx.flow !== 'IN') return false;
    if (movementFilter === 'OUT_ONLY' && tx.flow !== 'OUT') return false;
    if (movementFilter === 'WAITING_LIST' && tx.flow !== 'WAITING_LIST') return false;

    if (searchTerm && searchTerm.trim()) {
      return fuzzyMatch(
        [
          tx.productCode,
          tx.productName,
          tx.category,
          tx.subcategory,
          tx.docNo,
          tx.referenceNo,
          tx.batchNo,
          tx.partyName,
          tx.typeLabel,
          tx.orderType,
          tx.orderStatus,
          tx.notes,
        ],
        searchTerm
      );
    }
    return true;
  });

  const flowMetric = (tx, targetFlow) => (tx?.flow === targetFlow ? Number(tx.quantity || 0) : -1);
  const sorted = [...list];
  sorted.sort((a, b) => {
    switch (sortBy) {
      case 'date_asc':
        return new Date(a.date) - new Date(b.date);
      case 'date_desc':
        return new Date(b.date) - new Date(a.date);
      case 'qty_desc':
        return Number(b.quantity || 0) - Number(a.quantity || 0);
      case 'qty_asc':
        return Number(a.quantity || 0) - Number(b.quantity || 0);
      case 'in_desc':
        return flowMetric(b, 'IN') - flowMetric(a, 'IN');
      case 'in_asc':
        return flowMetric(a, 'IN') - flowMetric(b, 'IN');
      case 'out_desc':
        return flowMetric(b, 'OUT') - flowMetric(a, 'OUT');
      case 'out_asc':
        return flowMetric(a, 'OUT') - flowMetric(b, 'OUT');
      case 'waiting_desc':
        return flowMetric(b, 'WAITING_LIST') - flowMetric(a, 'WAITING_LIST');
      case 'waiting_asc':
        return flowMetric(a, 'WAITING_LIST') - flowMetric(b, 'WAITING_LIST');
      case 'amount_desc':
        return Number(b.amount || 0) - Number(a.amount || 0);
      case 'amount_asc':
        return Number(a.amount || 0) - Number(b.amount || 0);
      case 'code_asc':
        return (a.productCode || '').localeCompare(b.productCode || '', undefined, { numeric: true });
      case 'code_desc':
        return (b.productCode || '').localeCompare(a.productCode || '', undefined, { numeric: true });
      case 'name_asc':
        return (a.productName || '').localeCompare(b.productName || '', undefined, { sensitivity: 'base' });
      case 'name_desc':
        return (b.productName || '').localeCompare(a.productName || '', undefined, { sensitivity: 'base' });
      case 'type_asc':
        return (a.typeLabel || '').localeCompare(b.typeLabel || '', undefined, { sensitivity: 'base' });
      case 'type_desc':
        return (b.typeLabel || '').localeCompare(a.typeLabel || '', undefined, { sensitivity: 'base' });
      case 'doc_asc':
        return (a.docNo || a.referenceNo || '').localeCompare(b.docNo || b.referenceNo || '', undefined, { numeric: true, sensitivity: 'base' });
      case 'doc_desc':
        return (b.docNo || b.referenceNo || '').localeCompare(a.docNo || a.referenceNo || '', undefined, { numeric: true, sensitivity: 'base' });
      case 'batch_asc':
        return (a.orderStatus || a.batchNo || '').localeCompare(b.orderStatus || b.batchNo || '', undefined, { numeric: true, sensitivity: 'base' });
      case 'batch_desc':
        return (b.orderStatus || b.batchNo || '').localeCompare(a.orderStatus || a.batchNo || '', undefined, { numeric: true, sensitivity: 'base' });
      case 'party_asc':
        return (a.partyName || '').localeCompare(b.partyName || '', undefined, { sensitivity: 'base' });
      case 'party_desc':
        return (b.partyName || '').localeCompare(a.partyName || '', undefined, { sensitivity: 'base' });
      case 'flow_asc':
        return (a.flow || '').localeCompare(b.flow || '');
      case 'flow_desc':
        return (b.flow || '').localeCompare(a.flow || '');
      default:
        return new Date(b.date) - new Date(a.date);
    }
  });

  return sorted;
}

/**
 * Builds the Date-Wise Movement Matrix (matrixDates[] + matrixData[productId][dateStr])
 * separating completed Green IN, Red Invoice OUT, and Yellow Waiting List (Quotation/SO).
 */
export function buildProductInOutMatrix(transactions = [], visibleProductIds = null, movementFilter = 'ALL') {
  const visibleSet = visibleProductIds ? new Set(visibleProductIds) : null;
  const dateSet = new Set();
  const matrixData = {};

  for (const tx of Array.isArray(transactions) ? transactions : []) {
    if (visibleSet && !visibleSet.has(tx.productId)) continue;
    if (movementFilter === 'IN_ONLY' && tx.flow !== 'IN') continue;
    if (movementFilter === 'OUT_ONLY' && tx.flow !== 'OUT') continue;
    if (movementFilter === 'WAITING_LIST' && tx.flow !== 'WAITING_LIST') continue;

    const dateStr = formatDateKey(tx.date);
    if (!dateStr) continue;
    dateSet.add(dateStr);

    if (!matrixData[tx.productId]) matrixData[tx.productId] = {};
    if (!matrixData[tx.productId][dateStr]) {
      matrixData[tx.productId][dateStr] = {
        inQty: 0,
        outQty: 0,
        waitingQty: 0,
        inDocs: [],
        invoiceDocs: [],
        waitingDocs: [],
        transactions: [],
      };
    }

    const cell = matrixData[tx.productId][dateStr];
    const qty = Number(tx.quantity || 0);
    cell.transactions.push(tx);

    if (tx.flow === 'IN') {
      cell.inQty += qty;
      cell.inDocs.push({
        docNo: tx.docNo || tx.referenceNo,
        stageBadge: tx.stageBadge || 'PROD',
        qty,
        partyName: tx.partyName,
      });
    } else if (tx.flow === 'OUT') {
      cell.outQty += qty;
      cell.invoiceDocs.push({
        docNo: tx.docNo || tx.referenceNo,
        orderId: tx.orderId || null,
        stageBadge: tx.stageBadge || 'INV',
        qty,
        partyName: tx.partyName,
      });
    } else if (tx.flow === 'WAITING_LIST') {
      cell.waitingQty += qty;
      cell.waitingDocs.push({
        docNo: tx.docNo || tx.referenceNo,
        orderId: tx.orderId || null,
        stageBadge: tx.stageBadge || (tx.orderType === 'Quotation' ? 'QT' : 'SO'),
        orderType: tx.orderType,
        orderStatus: tx.orderStatus,
        qty,
        partyName: tx.partyName,
        deliveryDate: tx.deliveryDate,
      });
    }
  }

  const matrixDates = Array.from(dateSet).sort((a, b) => parseDateKeyToTime(a) - parseDateKeyToTime(b));
  return { matrixDates, matrixData };
}

/**
 * Shared option builder returning an `'ALL'` header option followed by sorted
 * count-annotated options for `SearchSelect` fuzzy filtering.
 */
function buildCountedFilterOptions(items, getValue, allOption) {
  const counts = new Map();
  for (const item of items) {
    const key = getValue(item);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const sortedKeys = Array.from(counts.keys()).sort((a, b) => a.localeCompare(b));
  return [
    typeof allOption === 'function' ? allOption(sortedKeys, counts) : allOption,
    ...sortedKeys.map((key) => {
      const count = counts.get(key) || 0;
      return {
        value: key,
        label: key,
        subLabel: `${count} product${count === 1 ? '' : 's'}`,
      };
    }),
  ];
}

/**
 * Builds Category options for the `/products/stock` fuzzy `SearchSelect` filter.
 */
export function buildCategoryFilterOptions(products = []) {
  const list = Array.isArray(products) ? products : [];
  return buildCountedFilterOptions(
    list,
    (p) => (p?.category && p.category !== 'N/A' ? String(p.category).trim() : ''),
    (sortedKeys) => ({
      value: 'ALL',
      label: `All Categories (${list.length})`,
      subLabel: `${sortedKeys.length} categor${sortedKeys.length === 1 ? 'y' : 'ies'}`,
    })
  );
}

/**
 * Builds Subcategory options scoped by active `categoryFilter` for fuzzy `SearchSelect`.
 */
export function buildSubcategoryFilterOptions(products = [], categoryFilter = 'ALL') {
  const list = Array.isArray(products) ? products : [];
  const scoped =
    categoryFilter === 'ALL'
      ? list
      : list.filter((p) => (p?.category || 'Uncategorised') === categoryFilter);

  return buildCountedFilterOptions(
    scoped,
    (p) =>
      p?.subcategory && p.subcategory !== '-' && p.subcategory !== 'N/A'
        ? String(p.subcategory).trim()
        : '',
    (sortedKeys) => ({
      value: 'ALL',
      label: `All Subcategories (${sortedKeys.length})`,
      subLabel: categoryFilter === 'ALL' ? `${scoped.length} products` : `In ${categoryFilter}`,
    })
  );
}
