'use strict';

// Allowed roles for Executive Dashboard (matches existing /dashboard/executive RouteGuard)
const EXEC_ALLOWED_ROLES = ['MAIN_MASTER', 'SUPERVISOR', 'ADMIN'];

// Roles permitted to view HR compensation / salary figures
const HR_PAY_ALLOWED_ROLES = ['MAIN_MASTER', 'ADMIN'];

// Indian GST State Code lookup
const INDIAN_STATE_CODES = {
  '01': 'Jammu & Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '25': 'Daman & Diu',
  '26': 'Dadra & Nagar Haveli',
  '27': 'Maharashtra',
  '28': 'Andhra Pradesh (Old)',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman & Nicobar',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory',
};

function resolveStateLabel(code) {
  if (!code) return 'Unspecified';
  const clean = String(code).trim().padStart(2, '0');
  return INDIAN_STATE_CODES[clean] ? `${clean} - ${INDIAN_STATE_CODES[clean]}` : String(code).trim();
}

function normalizeUom(raw) {
  if (!raw) return 'UNSPECIFIED';
  const s = String(raw).trim().toLowerCase();
  if (['kg', 'kgs', 'kilogram', 'kilograms'].includes(s)) return 'KG';
  if (['g', 'gm', 'grm', 'gram', 'grams'].includes(s)) return 'G';
  if (['l', 'ltr', 'liter', 'litre', 'liters', 'litres'].includes(s)) return 'L';
  if (['ml', 'milliliter', 'millilitre'].includes(s)) return 'ML';
  if (['nos', 'no', 'pcs', 'pc', 'piece', 'pieces', 'unit', 'units'].includes(s)) return 'NOS';
  if (['box', 'boxes'].includes(s)) return 'BOX';
  if (['bag', 'bags'].includes(s)) return 'BAG';
  if (['pack', 'packs', 'pkt'].includes(s)) return 'PACK';
  return String(raw).trim().toUpperCase();
}

// Dimension filters accepted across executive endpoints
const DIMENSION_FILTER_KEYS = [
  'customer',
  'product',
  'productCategory',
  'supplier',
  'rawMaterial',
  'productionLine',
  'batchStatus',
  'orderStatus',
  'poStatus',
  'grnQcStatus',
  'paymentStatus',
  'expenseCategory',
  'department',
  'salesEmployee',
  'stateCode',
];

// Explicit mapping of which dimension filters apply to each module
// Widgets/modules lacking a filter display "Not filtered by this"
const MODULE_APPLICABLE_FILTERS = {
  sales: ['customer', 'product', 'productCategory', 'orderStatus', 'paymentStatus', 'salesEmployee', 'stateCode'],
  purchase: ['supplier', 'rawMaterial', 'poStatus', 'grnQcStatus', 'paymentStatus'],
  grn: ['supplier', 'rawMaterial', 'poStatus', 'grnQcStatus'],
  inventory: ['product', 'productCategory', 'rawMaterial'],
  production: ['product', 'productCategory', 'rawMaterial', 'productionLine', 'batchStatus'],
  quality: ['product', 'productCategory', 'supplier', 'productionLine', 'batchStatus', 'grnQcStatus', 'department'],
  expenses: ['expenseCategory', 'paymentStatus', 'supplier'],
  finance: ['customer', 'supplier', 'paymentStatus', 'expenseCategory', 'stateCode'],
  hr: ['department'],
  alerts: ['customer', 'product', 'supplier', 'rawMaterial', 'poStatus', 'grnQcStatus', 'orderStatus', 'department'],
};

const KPI_FORMULAS = {
  netSales: 'Invoice, Tax Invoice & POS (excl. tax, excl. samples/cancelled) − Sales Returns',
  salesOrdersReceived: 'Count & value of Sales Orders (type = "Sales Order", excl. samples/cancelled)',
  approvedPoValue: 'Sum of RawMaterialPO value (APPROVED / ORDERED / PARTIALLY_RECEIVED / RECEIVED) by business date',
  grnsReceived: 'Count of GRNReceive records; pending QC (PENDING_LAB); missing supplier invoice number',
  rmStockValueFifo: 'Live FIFO valuation from computeRmStockCore (excl. & incl. GST) — As of today',
  fgStockValue: 'Finished goods stock valued at lot unit_cost, master total_cost, or sale_price — As of today',
  productionOutput: 'Good output from production_batch_day_outputs ÷ theoretical (and vs batch header planned qty)',
  totalExpenses: 'Sum of Expense records (excl. & incl. GST) by expense date',
  cashAndBankBalance: 'Sum of active bank_accounts.current_balance — As of today (imported bank_txn shown separately)',
  receivablesAndPayables: 'AR: Invoices/POS only (excl. SOs). AP: Positive payables separated from overpaid credits — As of today',
};

const DATE_PRESETS = [
  'today',
  'yesterday',
  'last_7d',
  'last_30d',
  'this_week',
  'this_month',
  'last_month',
  'this_quarter',
  'last_quarter',
  'this_fy',
  'last_fy',
  'all_time',
  'custom',
];

const COMPARE_MODES = ['previous', 'last_year', 'none'];
const GROUP_BY_MODES = ['day', 'week', 'month', 'quarter'];

const EXECUTIVE_TIMEZONE = 'Asia/Kolkata';

module.exports = {
  EXEC_ALLOWED_ROLES,
  HR_PAY_ALLOWED_ROLES,
  INDIAN_STATE_CODES,
  DIMENSION_FILTER_KEYS,
  MODULE_APPLICABLE_FILTERS,
  KPI_FORMULAS,
  DATE_PRESETS,
  COMPARE_MODES,
  GROUP_BY_MODES,
  EXECUTIVE_TIMEZONE,
  resolveStateLabel,
  normalizeUom,
};
