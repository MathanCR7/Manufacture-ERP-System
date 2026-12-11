export const DEFAULT_REPORT_PAGE_SIZE = 15;
export const REPORT_PAGE_SIZE_OPTIONS = [15, 25, 50, 100, 'ALL'];

/**
 * Derive searchable scalar values for a table row from its column definitions
 * whenever a table does not provide an explicit `searchFields` callback.
 */
export function extractDefaultSearchValues(row, columns = []) {
  if (!row || typeof row !== 'object') return [];
  const values = [];
  for (const col of columns) {
    if (typeof col.csvValue === 'function') {
      values.push(col.csvValue(row));
    } else if (typeof col.sortValue === 'function') {
      values.push(col.sortValue(row));
    } else if (col.key && row[col.key] !== undefined && row[col.key] !== null) {
      values.push(row[col.key]);
    }
  }
  if (values.length === 0) {
    for (const val of Object.values(row)) {
      if (val !== null && val !== undefined && (typeof val === 'string' || typeof val === 'number')) {
        values.push(val);
      }
    }
  }
  return values;
}

/**
 * Slice rows into pages of `pageSize` when filtered records exceed `threshold` (15).
 */
export function paginateReportRows(
  rows = [],
  {
    page = 1,
    pageSize = DEFAULT_REPORT_PAGE_SIZE,
    threshold = DEFAULT_REPORT_PAGE_SIZE,
  } = {}
) {
  const list = Array.isArray(rows) ? rows : [];
  const totalRecords = list.length;
  const showPagination = totalRecords > threshold;
  const isAll = pageSize === 'ALL' || Number(pageSize) <= 0;
  const numericPageSize = isAll
    ? Math.max(1, totalRecords)
    : Math.max(1, Number(pageSize) || DEFAULT_REPORT_PAGE_SIZE);

  if (!showPagination || isAll) {
    return {
      visibleRows: list,
      currentPage: 1,
      totalPages: 1,
      totalRecords,
      pageSize: isAll ? 'ALL' : numericPageSize,
      effectivePageSize: numericPageSize,
      showPagination,
    };
  }

  const totalPages = Math.max(1, Math.ceil(totalRecords / numericPageSize));
  const currentPage = Math.min(Math.max(1, Number(page) || 1), totalPages);
  const startIdx = (currentPage - 1) * numericPageSize;

  return {
    visibleRows: list.slice(startIdx, startIdx + numericPageSize),
    currentPage,
    totalPages,
    totalRecords,
    pageSize: numericPageSize,
    effectivePageSize: numericPageSize,
    showPagination: true,
  };
}
