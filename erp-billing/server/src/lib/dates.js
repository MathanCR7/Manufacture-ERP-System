const MS_PER_DAY = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 330 * 60 * 1000; // UTC+05:30

function startOfDayIST(input) {
  if (typeof input === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(input.trim())) {
    const [y, m, d] = input.trim().split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d) - IST_OFFSET_MS);
  }
  const d = input instanceof Date ? new Date(input.getTime()) : new Date(input);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date value: ${input}`);
  }
  const shifted = new Date(d.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(shifted.getUTCFullYear(), shifted.getUTCMonth(), shifted.getUTCDate()) - IST_OFFSET_MS);
}

function formatDateISTISO(input) {
  if (!input) return null;
  const d = input instanceof Date ? new Date(input.getTime()) : new Date(input);
  if (Number.isNaN(d.getTime())) return null;
  const shifted = new Date(d.getTime() + IST_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/**
 * Evaluates a user's real-time status without any cron job:
 * - isActive === false -> INACTIVE
 * - inactiveFrom reached (start of day IST) -> INACTIVE
 * - inactiveFrom in the future -> SCHEDULED
 * - otherwise -> ACTIVE
 */
function getEffectiveUserStatus(user, now = new Date()) {
  if (!user || !user.isActive) return 'INACTIVE';
  if (!user.inactiveFrom) return 'ACTIVE';
  const effectiveCutoff = startOfDayIST(user.inactiveFrom).getTime();
  return now.getTime() >= effectiveCutoff ? 'INACTIVE' : 'SCHEDULED';
}

function isUserEffectivelyActive(user, now = new Date()) {
  return getEffectiveUserStatus(user, now) !== 'INACTIVE';
}

function startOfDayUTC(input) {
  const d = input instanceof Date ? new Date(input.getTime()) : new Date(input);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid date value: ${input}`);
  }
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

function parseDateInput(value) {
  if (!value) throw new Error('Date is required');
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) {
    const [y, m, d] = value.trim().split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  return startOfDayUTC(value);
}

function formatDateISO(input) {
  const d = startOfDayUTC(input);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateDisplay(input) {
  if (!input) return '—';
  const d = startOfDayUTC(input);
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function addDaysUTC(input, days) {
  const d = startOfDayUTC(input);
  d.setUTCDate(d.getUTCDate() + Number(days));
  return d;
}

function daysInMonthUTC(year, monthIndex) {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function addMonthsUTC(input, months) {
  const d = startOfDayUTC(input);
  const origDay = d.getUTCDate();
  const totalMonths = d.getUTCFullYear() * 12 + d.getUTCMonth() + Number(months);
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = ((totalMonths % 12) + 12) % 12;
  const maxDay = daysInMonthUTC(targetYear, targetMonth);
  return new Date(Date.UTC(targetYear, targetMonth, Math.min(origDay, maxDay)));
}

function addYearsUTC(input, years) {
  return addMonthsUTC(input, Number(years) * 12);
}

function diffDaysUTC(laterDate, earlierDate) {
  const a = startOfDayUTC(laterDate).getTime();
  const b = startOfDayUTC(earlierDate).getTime();
  return Math.round((a - b) / MS_PER_DAY);
}

const CYCLE_MONTHS = {
  MONTHLY: 1,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  YEARLY: 12,
  TWO_YEARLY: 24,
  THREE_YEARLY: 36,
};

function getCycleMonths(billingCycle, customMonths = 1) {
  if (billingCycle === 'CUSTOM') {
    const parsed = Number.parseInt(customMonths, 10);
    return Number.isFinite(parsed) && parsed >= 1 ? Math.min(60, parsed) : 1;
  }
  return CYCLE_MONTHS[billingCycle] || 1;
}

/**
 * Computes an inclusive advance billing period [periodStart, periodEnd]
 * and the following cycle's nextBillingDate.
 */
function computeBillingPeriod(startInput, billingCycle, customMonths = 1) {
  const periodStart = startOfDayUTC(startInput);
  const months = getCycleMonths(billingCycle, customMonths);
  const nextBillingDate = addMonthsUTC(periodStart, months);
  const periodEnd = addDaysUTC(nextBillingDate, -1);
  return {
    periodStart,
    periodEnd,
    nextBillingDate,
    months,
  };
}

function buildActivePeriodKey(customerId, periodStart, periodEnd) {
  return `${customerId}:${formatDateISO(periodStart)}:${formatDateISO(periodEnd)}`;
}

module.exports = {
  MS_PER_DAY,
  IST_OFFSET_MS,
  startOfDayUTC,
  startOfDayIST,
  formatDateISTISO,
  getEffectiveUserStatus,
  isUserEffectivelyActive,
  parseDateInput,
  formatDateISO,
  formatDateDisplay,
  addDaysUTC,
  addMonthsUTC,
  addYearsUTC,
  diffDaysUTC,
  computeBillingPeriod,
  getCycleMonths,
  CYCLE_MONTHS,
  buildActivePeriodKey,
};
