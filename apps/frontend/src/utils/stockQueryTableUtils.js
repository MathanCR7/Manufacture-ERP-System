/**
 * Shared sorting, filtering, display, and deep-link helpers for RM & Product Stock Query modals.
 */

export const formatShortName = (name, maxChars = 8, fallback = 'Unknown') => {
  const raw = String(name || fallback).trim();
  if (raw.length <= maxChars) return raw;
  return `${raw.slice(0, maxChars)}...`;
};

export const sortTableRows = (rows, sortState, accessors) => {
  if (!sortState?.key || !accessors?.[sortState.key]) return rows;
  const getter = accessors[sortState.key];
  const dir = sortState.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = getter(a);
    const vb = getter(b);
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    if (va instanceof Date || vb instanceof Date) {
      return ((new Date(va).getTime() || 0) - (new Date(vb).getTime() || 0)) * dir;
    }
    if (typeof va === 'number' && typeof vb === 'number') {
      return (va - vb) * dir;
    }
    return String(va).localeCompare(String(vb), undefined, { numeric: true, sensitivity: 'base' }) * dir;
  });
};

export const nextSortState = (prev, key, defaultDir = 'asc') => {
  if (prev?.key === key) {
    return { key, dir: prev.dir === 'asc' ? 'desc' : 'asc' };
  }
  return { key, dir: defaultDir };
};

export const matchesSearchQuery = (query, fields) => {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => String(f ?? '').toLowerCase().includes(q));
};

export const isProductionBatchCompleted = (status) => {
  const s = String(status || '').trim().toUpperCase();
  return s === 'COMPLETED' || s === 'QC_PASSED' || s === 'FINISHED' || s.includes('COMPLET');
};

/**
 * Builds deep-link URL to the respective production page, opening CleanSheet
 * for completed batches/days and FloorCockpit for in-progress / planned ones.
 */
export const buildProductionRedirectUrl = (b) => {
  if (!b) return null;
  const batchId = b.batchId || b.id;
  const rawQuery = b.rawReferenceNo || b.referenceNo || b.batchNo || batchId || '';
  const searchQuery = String(rawQuery).split('•')[0].trim();
  const typeUpper = String(b.productionType || '').toUpperCase();
  const basePath = typeUpper.includes('ORDER')
    ? '/production/order-based'
    : (typeUpper.includes('STOCK') || typeUpper.includes('ADJUST'))
      ? '/production/stock-update'
      : '/production/standard';

  const params = new URLSearchParams();
  if (searchQuery) params.set('search', searchQuery);
  if (batchId) {
    if (isProductionBatchCompleted(b.status ?? b.batchStatus)) {
      params.set('reportBatchId', String(batchId));
    } else {
      params.set('cockpitBatchId', String(batchId));
      params.set('mode', 'steps');
    }
  }
  if (b.dayNo) {
    params.set('dayNo', String(b.dayNo));
  }
  return `${basePath}?${params.toString()}`;
};
