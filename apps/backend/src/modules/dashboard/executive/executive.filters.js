'use strict';

const { z } = require('zod');
const {
  DATE_PRESETS,
  COMPARE_MODES,
  GROUP_BY_MODES,
  DIMENSION_FILTER_KEYS,
  MODULE_APPLICABLE_FILTERS,
  EXECUTIVE_TIMEZONE,
} = require('./executive.constants');

const num = (v) => {
  if (v === null || v === undefined) return 0;
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
};

const r2 = (v) => Math.round((num(v) + Number.EPSILON) * 100) / 100;

function growthPct(current, previous) {
  const prev = num(previous);
  if (prev === 0) return null;
  return r2(((num(current) - prev) / Math.abs(prev)) * 100);
}

function makeMetric({ value = null, previousValue = null, status = 'available', note = null, ...extra } = {}) {
  const changePct =
    value !== null && previousValue !== null && typeof value === 'number' && typeof previousValue === 'number'
      ? growthPct(value, previousValue)
      : null;
  return {
    value,
    previousValue,
    changePct,
    status,
    note,
    ...extra,
  };
}

// Convert any Date to YYYY-MM-DD in Asia/Kolkata
function toKolkataDateParts(date = new Date()) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: EXECUTIVE_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const [y, m, d] = fmt.format(date).split('-').map(Number);
  return { y, m, d }; // m is 1..12
}

// Build UTC Date corresponding to Asia/Kolkata midnight (00:00:00.000+05:30) or end-of-day (23:59:59.999+05:30)
function kolkataBoundary(y, m, d, endOfDay = false) {
  const pad = (n) => String(n).padStart(2, '0');
  const time = endOfDay ? '23:59:59.999' : '00:00:00.000';
  return new Date(`${y}-${pad(m)}-${pad(d)}T${time}+05:30`);
}

function formatKolkataYMD(date) {
  const { y, m, d } = toKolkataDateParts(date);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function addDaysYMD(y, m, d, deltaDays) {
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

function parseYmd(str) {
  if (!str || !/^\d{4}-\d{2}-\d{2}$/.test(str)) return null;
  const [y, m, d] = str.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return { y, m, d };
}

/**
 * Resolve Asia/Kolkata date range with April–March Indian Financial Year.
 */
function resolveDateRange({ preset = 'this_fy', from, to, compare = 'previous', groupBy } = {}, now = new Date()) {
  const today = toKolkataDateParts(now);
  const key = DATE_PRESETS.includes(String(preset || '').toLowerCase().trim())
    ? String(preset).toLowerCase().trim()
    : 'this_fy';

  let startParts = null;
  let endParts = today;
  let label = 'This FY';

  // If explicit custom from/to passed without preset or preset=custom
  const parsedFrom = parseYmd(from);
  const parsedTo = parseYmd(to);
  if (key === 'custom' || (parsedFrom && parsedTo && preset === undefined)) {
    if (parsedFrom && parsedTo) {
      startParts = parsedFrom;
      endParts = parsedTo;
      if (kolkataBoundary(startParts.y, startParts.m, startParts.d) > kolkataBoundary(endParts.y, endParts.m, endParts.d)) {
        const tmp = startParts;
        startParts = endParts;
        endParts = tmp;
      }
      label = `${formatParts(startParts)} to ${formatParts(endParts)}`;
    } else {
      startParts = parsedFrom || today;
      endParts = parsedTo || today;
      label = 'Custom Range';
    }
  } else if (key === 'today') {
    startParts = today;
    endParts = today;
    label = 'Today';
  } else if (key === 'yesterday') {
    const yest = addDaysYMD(today.y, today.m, today.d, -1);
    startParts = yest;
    endParts = yest;
    label = 'Yesterday';
  } else if (key === 'last_7d') {
    startParts = addDaysYMD(today.y, today.m, today.d, -6);
    endParts = today;
    label = 'Last 7 Days';
  } else if (key === 'last_30d') {
    startParts = addDaysYMD(today.y, today.m, today.d, -29);
    endParts = today;
    label = 'Last 30 Days';
  } else if (key === 'this_week') {
    // Monday-start week in IST
    const dow = new Date(Date.UTC(today.y, today.m - 1, today.d)).getUTCDay(); // 0=Sun..6=Sat
    const diffToMon = dow === 0 ? -6 : 1 - dow;
    startParts = addDaysYMD(today.y, today.m, today.d, diffToMon);
    endParts = today;
    label = 'This Week';
  } else if (key === 'this_month') {
    startParts = { y: today.y, m: today.m, d: 1 };
    endParts = today;
    label = 'This Month';
  } else if (key === 'last_month') {
    const lmY = today.m === 1 ? today.y - 1 : today.y;
    const lmM = today.m === 1 ? 12 : today.m - 1;
    startParts = { y: lmY, m: lmM, d: 1 };
    endParts = { y: lmY, m: lmM, d: daysInMonth(lmY, lmM) };
    label = 'Last Month';
  } else if (key === 'this_quarter') {
    // Indian FY quarters: Q1 Apr-Jun, Q2 Jul-Sep, Q3 Oct-Dec, Q4 Jan-Mar
    const qStartM = Math.floor((today.m - 1) / 3) * 3 + 1;
    startParts = { y: today.y, m: qStartM, d: 1 };
    endParts = today;
    label = 'This Quarter';
  } else if (key === 'last_quarter') {
    const curQStartM = Math.floor((today.m - 1) / 3) * 3 + 1;
    const prevQStartM = curQStartM === 1 ? 10 : curQStartM - 3;
    const prevQY = curQStartM === 1 ? today.y - 1 : today.y;
    const prevQEndM = prevQStartM + 2;
    startParts = { y: prevQY, m: prevQStartM, d: 1 };
    endParts = { y: prevQY, m: prevQEndM, d: daysInMonth(prevQY, prevQEndM) };
    label = 'Last Quarter';
  } else if (key === 'this_fy') {
    const fyStartY = today.m >= 4 ? today.y : today.y - 1;
    startParts = { y: fyStartY, m: 4, d: 1 };
    endParts = { y: fyStartY + 1, m: 3, d: 31 };
    label = `FY ${fyStartY}-${String((fyStartY + 1) % 100).padStart(2, '0')}`;
  } else if (key === 'last_fy') {
    const fyStartY = (today.m >= 4 ? today.y : today.y - 1) - 1;
    startParts = { y: fyStartY, m: 4, d: 1 };
    endParts = { y: fyStartY + 1, m: 3, d: 31 };
    label = `FY ${fyStartY}-${String((fyStartY + 1) % 100).padStart(2, '0')}`;
  } else if (key === 'all_time') {
    return {
      preset: 'all_time',
      label: 'All Time',
      from: null,
      to: null,
      start: null,
      end: null,
      days: null,
      compare: 'none',
      prevFrom: null,
      prevTo: null,
      prevStart: null,
      prevEnd: null,
      groupBy: GROUP_BY_MODES.includes(groupBy) ? groupBy : 'month',
      timezone: EXECUTIVE_TIMEZONE,
    };
  }

  const start = kolkataBoundary(startParts.y, startParts.m, startParts.d, false);
  const end = kolkataBoundary(endParts.y, endParts.m, endParts.d, true);
  const days = Math.max(1, Math.round((end.getTime() - start.getTime() + 1) / 86400000));

  const validCompare = COMPARE_MODES.includes(String(compare || '').toLowerCase())
    ? String(compare).toLowerCase()
    : 'previous';

  let prevStart = null;
  let prevEnd = null;
  let prevFrom = null;
  let prevTo = null;

  if (validCompare === 'previous') {
    if (key === 'last_month') {
      // Exact full calendar month prior to last_month (e.g. Nov 1–30 vs Oct 1–31, never Oct 2–31)
      const pmY = startParts.m === 1 ? startParts.y - 1 : startParts.y;
      const pmM = startParts.m === 1 ? 12 : startParts.m - 1;
      const pStart = { y: pmY, m: pmM, d: 1 };
      const pEnd = { y: pmY, m: pmM, d: daysInMonth(pmY, pmM) };
      prevStart = kolkataBoundary(pStart.y, pStart.m, pStart.d, false);
      prevEnd = kolkataBoundary(pEnd.y, pEnd.m, pEnd.d, true);
      prevFrom = formatParts(pStart);
      prevTo = formatParts(pEnd);
    } else if (key === 'last_quarter') {
      // Exact previous Indian FY quarter (e.g. Q2 Jul–Sep vs Q1 Apr–Jun, never Mar 31–Jun 30)
      const pqStartM = startParts.m === 1 ? 10 : startParts.m - 3;
      const pqY = startParts.m === 1 ? startParts.y - 1 : startParts.y;
      const pqEndM = pqStartM + 2;
      const pStart = { y: pqY, m: pqStartM, d: 1 };
      const pEnd = { y: pqY, m: pqEndM, d: daysInMonth(pqY, pqEndM) };
      prevStart = kolkataBoundary(pStart.y, pStart.m, pStart.d, false);
      prevEnd = kolkataBoundary(pEnd.y, pEnd.m, pEnd.d, true);
      prevFrom = formatParts(pStart);
      prevTo = formatParts(pEnd);
    } else if (key === 'this_fy' || key === 'last_fy') {
      // Exact previous April–March Indian Financial Year (handles leap years accurately)
      const pStart = { y: startParts.y - 1, m: 4, d: 1 };
      const pEnd = { y: endParts.y - 1, m: 3, d: 31 };
      prevStart = kolkataBoundary(pStart.y, pStart.m, pStart.d, false);
      prevEnd = kolkataBoundary(pEnd.y, pEnd.m, pEnd.d, true);
      prevFrom = formatParts(pStart);
      prevTo = formatParts(pEnd);
    } else {
      const pEnd = addDaysYMD(startParts.y, startParts.m, startParts.d, -1);
      const pStart = addDaysYMD(pEnd.y, pEnd.m, pEnd.d, -(days - 1));
      prevStart = kolkataBoundary(pStart.y, pStart.m, pStart.d, false);
      prevEnd = kolkataBoundary(pEnd.y, pEnd.m, pEnd.d, true);
      prevFrom = formatParts(pStart);
      prevTo = formatParts(pEnd);
    }
  } else if (validCompare === 'last_year') {
    const pStart = { y: startParts.y - 1, m: startParts.m, d: Math.min(startParts.d, daysInMonth(startParts.y - 1, startParts.m)) };
    const pEnd = { y: endParts.y - 1, m: endParts.m, d: Math.min(endParts.d, daysInMonth(endParts.y - 1, endParts.m)) };
    prevStart = kolkataBoundary(pStart.y, pStart.m, pStart.d, false);
    prevEnd = kolkataBoundary(pEnd.y, pEnd.m, pEnd.d, true);
    prevFrom = formatParts(pStart);
    prevTo = formatParts(pEnd);
  }

  const resolvedGroupBy = GROUP_BY_MODES.includes(String(groupBy || '').toLowerCase())
    ? String(groupBy).toLowerCase()
    : days <= 31
      ? 'day'
      : days <= 120
        ? 'week'
        : 'month';

  return {
    preset: key,
    label,
    from: formatParts(startParts),
    to: formatParts(endParts),
    start,
    end,
    days,
    compare: validCompare,
    prevFrom,
    prevTo,
    prevStart,
    prevEnd,
    groupBy: resolvedGroupBy,
    timezone: EXECUTIVE_TIMEZONE,
  };
}

function formatParts(p) {
  return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`;
}

function splitMulti(val) {
  if (!val) return [];
  const raw = Array.isArray(val) ? val : String(val).split(',');
  return Array.from(new Set(raw.map((s) => String(s || '').trim()).filter(Boolean)));
}

const querySchema = z.object({
  preset: z.string().optional(),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('')),
  compare: z.enum(['previous', 'last_year', 'none']).optional(),
  groupBy: z.enum(['day', 'week', 'month', 'quarter']).optional(),
  page: z.coerce.number().int().min(1).max(10000).optional(),
  pageSize: z.coerce.number().int().min(1).max(200).optional(),
  search: z.string().max(120).optional(),
  format: z.enum(['xlsx', 'pdf']).optional(),
}).passthrough();

function parseExecutiveFilters(query = {}, now = new Date()) {
  const parsed = querySchema.parse(query);
  const range = resolveDateRange({
    preset: parsed.preset || (parsed.from && parsed.to ? 'custom' : 'this_fy'),
    from: parsed.from || undefined,
    to: parsed.to || undefined,
    compare: parsed.compare || 'previous',
    groupBy: parsed.groupBy || undefined,
  }, now);

  const dims = {};
  const activeDimKeys = [];
  for (const key of DIMENSION_FILTER_KEYS) {
    const vals = splitMulti(query[key]);
    dims[key] = vals;
    if (vals.length > 0) activeDimKeys.push(key);
  }

  return {
    range,
    dims,
    activeDimKeys,
    page: parsed.page || 1,
    pageSize: parsed.pageSize || 25,
    search: (parsed.search || '').trim(),
    format: parsed.format || 'xlsx',
  };
}

function getNotFilteredKeys(moduleName, activeDimKeys = []) {
  const applicable = new Set(MODULE_APPLICABLE_FILTERS[moduleName] || []);
  return activeDimKeys.filter((k) => !applicable.has(k));
}

function inDateRange(dt, start, end) {
  if (!start && !end) return true;
  if (!dt) return false;
  const t = new Date(dt).getTime();
  if (Number.isNaN(t)) return false;
  if (start && t < start.getTime()) return false;
  if (end && t > end.getTime()) return false;
  return true;
}

/**
 * Bucket any timestamp into day / week / month / quarter label in Asia/Kolkata.
 */
function bucketKey(dateVal, groupBy = 'month') {
  if (!dateVal) return null;
  const dt = new Date(dateVal);
  if (Number.isNaN(dt.getTime())) return null;
  const { y, m, d } = toKolkataDateParts(dt);
  const pad = (x) => String(x).padStart(2, '0');
  if (groupBy === 'day') {
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  if (groupBy === 'week') {
    const utc = new Date(Date.UTC(y, m - 1, d));
    const day = utc.getUTCDay() || 7;
    utc.setUTCDate(utc.getUTCDate() - day + 1);
    return `W:${utc.getUTCFullYear()}-${pad(utc.getUTCMonth() + 1)}-${pad(utc.getUTCDate())}`;
  }
  if (groupBy === 'quarter') {
    // Indian FY quarters: Q1 Apr-Jun, Q2 Jul-Sep, Q3 Oct-Dec, Q4 Jan-Mar
    const fyStart = m >= 4 ? y : y - 1;
    const fyQ = m >= 4 ? Math.floor((m - 4) / 3) + 1 : 4;
    return `FY${String(fyStart).slice(-2)}-${String(fyStart + 1).slice(-2)} Q${fyQ}`;
  }
  return `${y}-${pad(m)}`;
}

function paginate(items = [], page = 1, pageSize = 25) {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    rows: items.slice(start, start + pageSize),
    pagination: { page: safePage, pageSize, total, totalPages },
  };
}

module.exports = {
  num,
  r2,
  growthPct,
  makeMetric,
  toKolkataDateParts,
  kolkataBoundary,
  formatKolkataYMD,
  resolveDateRange,
  parseExecutiveFilters,
  getNotFilteredKeys,
  inDateRange,
  bucketKey,
  paginate,
  splitMulti,
};
