/**
 * All monetary amounts in the database and calculations are stored as integer paise.
 * 1 INR = 100 paise.
 */

function rupeesToPaise(rupees) {
  const num = Number(rupees);
  if (!Number.isFinite(num)) {
    throw new Error('Invalid monetary amount');
  }
  return Math.round(num * 100);
}

function paiseToRupees(paise) {
  return Number(paise || 0) / 100;
}

function percentOfPaise(amountPaise, percent) {
  const bps = Math.round(Number(percent || 0) * 100);
  if (!Number.isFinite(bps) || bps === 0) return 0;
  return Math.round((Number(amountPaise || 0) * bps) / 10000);
}

function formatINR(paise, { showDecimals = false } = {}) {
  const value = paiseToRupees(paise);
  const hasFraction = Math.abs(Number(paise || 0) % 100) !== 0;
  const decimals = showDecimals || hasFraction ? 2 : 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: decimals,
    maximumFractionDigits: 2,
  }).format(value);
}

module.exports = {
  rupeesToPaise,
  paiseToRupees,
  percentOfPaise,
  formatINR,
};
