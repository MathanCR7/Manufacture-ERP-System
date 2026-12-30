import {
  Home,
  Package,
  Heart,
  ShoppingCart,
  ListOrdered,
  Truck,
  CreditCard,
  Receipt,
  MapPin,
  User,
  HelpCircle
} from 'lucide-react';

export const THEME_KEY = 'cp_store_theme';
export const VIEW_MODE_KEY = 'cp_store_view_mode';
export const SIDEBAR_COLLAPSED_KEY = 'cp_store_sidebar_collapsed';

export const PORTAL_BRAND_NAME = 'HORECA';
export const PORTAL_BRAND_SHORT = 'HO';
export const PORTAL_BRAND_TAGLINE = 'B2B Store Portal';

export const PACKING_DELIVERY_RATE = 0.06; // 6% of total product amount (excl. GST)
export const PACKING_GST_RATE = 18; // 18% IGST on packing & delivery charge

export const PORTAL_BASE_PATH = '/customer-portal';

export const PORTAL_ROUTES = {
  login: '/customer-portal/login',
  store: '/customer-portal/store',
  dashboard: '/customer-portal/dashboard',
  addOrder: '/customer-portal/add-order',
  products: '/customer-portal/add-order', // merged into single page
  wishlist: '/customer-portal/wishlist',
  cart: '/customer-portal/add-order', // inline collapsible cart drawer on add-order
  orders: '/customer-portal/orders',
  track: '/customer-portal/track',
  payments: '/customer-portal/payments',
  invoices: '/customer-portal/invoices',
  addresses: '/customer-portal/addresses',
  profile: '/customer-portal/profile',
  help: '/customer-portal/help'
};

export const PORTAL_NAV_ITEMS = [
  { id: 'dashboard', group: 'Overview', label: 'Dashboard', path: PORTAL_ROUTES.store, matchPaths: [PORTAL_ROUTES.store, PORTAL_ROUTES.dashboard], icon: Home, badgeKey: null, toneClass: 'bg-indigo-100 text-indigo-600 dark:bg-indigo-500/20 dark:text-indigo-300' },
  { id: 'add_order', group: 'Shop', label: 'Order Products', path: PORTAL_ROUTES.addOrder, matchPaths: [PORTAL_ROUTES.addOrder, '/customer-portal/products'], icon: Package, badgeKey: null, toneClass: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300' },
  { id: 'wishlist', group: 'Shop', label: 'Wishlist', path: PORTAL_ROUTES.wishlist, matchPaths: [PORTAL_ROUTES.wishlist], icon: Heart, badgeKey: 'wishlistCount', toneClass: 'bg-rose-100 text-rose-600 dark:bg-rose-500/20 dark:text-rose-300' },
  { id: 'orders', group: 'Orders', label: 'My Orders', path: PORTAL_ROUTES.orders, matchPaths: [PORTAL_ROUTES.orders], icon: ListOrdered, badgeKey: 'ordersCount', toneClass: 'bg-sky-100 text-sky-600 dark:bg-sky-500/20 dark:text-sky-300' },
  { id: 'track', group: 'Orders', label: 'Track Package', path: PORTAL_ROUTES.track, matchPaths: [PORTAL_ROUTES.track], icon: Truck, badgeKey: null, toneClass: 'bg-cyan-100 text-cyan-600 dark:bg-cyan-500/20 dark:text-cyan-300' },
  { id: 'payments', group: 'Accounts', label: 'Payments', path: PORTAL_ROUTES.payments, matchPaths: [PORTAL_ROUTES.payments], icon: CreditCard, badgeKey: null, toneClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' },
  { id: 'invoices', group: 'Accounts', label: 'Billing Summary', path: PORTAL_ROUTES.invoices, matchPaths: [PORTAL_ROUTES.invoices], icon: Receipt, badgeKey: null, toneClass: 'bg-purple-100 text-purple-600 dark:bg-purple-500/20 dark:text-purple-300' },
  { id: 'addresses', group: 'Account', label: 'Addresses', path: PORTAL_ROUTES.addresses, matchPaths: [PORTAL_ROUTES.addresses], icon: MapPin, badgeKey: null, toneClass: 'bg-orange-100 text-orange-600 dark:bg-orange-500/20 dark:text-orange-300' },
  { id: 'profile', group: 'Account', label: 'Profile', path: PORTAL_ROUTES.profile, matchPaths: [PORTAL_ROUTES.profile], icon: User, badgeKey: null, toneClass: 'bg-blue-100 text-blue-600 dark:bg-blue-500/20 dark:text-blue-300' },
  { id: 'help', group: 'Account', label: 'Help & Support', path: PORTAL_ROUTES.help, matchPaths: [PORTAL_ROUTES.help], icon: HelpCircle, badgeKey: null, toneClass: 'bg-slate-200/80 text-slate-600 dark:bg-slate-700/60 dark:text-slate-300' }
];

export const PORTAL_NAV_GROUP_META = [
  { id: 'Shop', label: 'Shop', icon: ShoppingCart, toneClass: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-300' },
  { id: 'Orders', label: 'Orders', icon: ListOrdered, toneClass: 'bg-sky-100 text-sky-600 dark:bg-sky-500/20 dark:text-sky-300' },
  { id: 'Accounts', label: 'Accounts', icon: CreditCard, toneClass: 'bg-purple-100 text-purple-600 dark:bg-purple-500/20 dark:text-purple-300' },
  { id: 'Account', label: 'Account', icon: User, toneClass: 'bg-amber-100 text-amber-600 dark:bg-amber-500/20 dark:text-amber-300' }
];

export const PORTAL_NAV_GROUPS = ['Overview', 'Shop', 'Orders', 'Accounts', 'Account'];

export const PAGE_META_BY_PATH = {
  [PORTAL_ROUTES.store]: { id: 'dashboard', title: null, isDashboard: true },
  [PORTAL_ROUTES.dashboard]: { id: 'dashboard', title: null, isDashboard: true },
  [PORTAL_ROUTES.addOrder]: { id: 'add_order', title: 'Order Products' },
  '/customer-portal/products': { id: 'add_order', title: 'Order Products' },
  [PORTAL_ROUTES.wishlist]: { id: 'wishlist', title: 'My Wishlist' },
  [PORTAL_ROUTES.orders]: { id: 'orders', title: 'My Orders' },
  [PORTAL_ROUTES.track]: { id: 'track', title: 'Track Package' },
  [PORTAL_ROUTES.payments]: { id: 'payments', title: 'Payments & Balance' },
  [PORTAL_ROUTES.invoices]: { id: 'invoices', title: 'Billing Summary' },
  [PORTAL_ROUTES.addresses]: { id: 'addresses', title: 'Delivery & Billing Addresses' },
  [PORTAL_ROUTES.profile]: { id: 'profile', title: 'Account Profile' },
  [PORTAL_ROUTES.help]: { id: 'help', title: 'Help & Support' }
};

export const fmtINR = (v) =>
  `₹${Number(v || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

export const fmtRoundOff = (v) => {
  const n = Number(v || 0);
  return `${n >= 0 ? '+' : '-'}₹${Math.abs(n).toFixed(2)}`;
};

export const fmtCompactINR = (v) => {
  const n = Number(v || 0);
  return Number.isInteger(n)
    ? `₹${n.toLocaleString('en-IN')}`
    : `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

export const fmtShortINR = (v) => {
  const n = Number(v || 0);
  if (n >= 100000) return `₹${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `₹${Math.round(n)}`;
};

export const getInitials = (text, fallback = 'VI') => {
  const raw = String(text || fallback).trim();
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return raw.slice(0, 2).toUpperCase() || fallback;
};

export const PAYMENT_UNLOCKED_STATUSES = [
  'ORDER_RECEIVED',
  'WAITING_FOR_DISPATCH',
  'ON_PRODUCTION',
  'SALES_ORDER_RAISED',
  'COURIER_SCHEDULED',
  'OUT_FOR_DELIVERY',
  'DISPATCHED',
  'DELIVERED',
  'INVOICED'
];

export const ACTIVE_TRACK_STATUSES = [
  'ORDER_PLACED',
  'REQUESTED',
  'ORDER_RECEIVED',
  'WAITING_FOR_DISPATCH',
  'ON_PRODUCTION',
  'SALES_ORDER_RAISED',
  'COURIER_SCHEDULED',
  'OUT_FOR_DELIVERY',
  'DISPATCHED'
];

export const CATEGORY_PALETTE = [
  { key: 'cassata', dot: 'bg-pink-500', bar: 'bg-pink-500', topBorder: 'border-t-pink-500', text: 'text-pink-600 dark:text-pink-400', activeBg: 'bg-pink-600 border-pink-600 text-white' },
  { key: 'family pack', dot: 'bg-blue-600', bar: 'bg-blue-600', topBorder: 'border-t-blue-600', text: 'text-blue-600 dark:text-blue-400', activeBg: 'bg-blue-600 border-blue-600 text-white' },
  { key: 'fd gallon', dot: 'bg-amber-700', bar: 'bg-amber-700', topBorder: 'border-t-amber-700', text: 'text-amber-700 dark:text-amber-400', activeBg: 'bg-amber-700 border-amber-700 text-white' },
  { key: 'gallon', dot: 'bg-amber-500', bar: 'bg-amber-500', topBorder: 'border-t-amber-500', text: 'text-amber-600 dark:text-amber-400', activeBg: 'bg-amber-600 border-amber-600 text-white' },
  { key: 'ice cream', dot: 'bg-slate-500', bar: 'bg-slate-500', topBorder: 'border-t-slate-500', text: 'text-slate-600 dark:text-slate-400', activeBg: 'bg-slate-600 border-slate-600 text-white' },
  { key: 'kulfi', dot: 'bg-rose-600', bar: 'bg-rose-600', topBorder: 'border-t-rose-600', text: 'text-rose-600 dark:text-rose-400', activeBg: 'bg-rose-600 border-rose-600 text-white' },
  { key: 'matka', dot: 'bg-orange-800', bar: 'bg-orange-800', topBorder: 'border-t-orange-800', text: 'text-orange-800 dark:text-orange-400', activeBg: 'bg-orange-800 border-orange-800 text-white' },
  { key: 'popsicle', dot: 'bg-violet-600', bar: 'bg-violet-600', topBorder: 'border-t-violet-600', text: 'text-violet-600 dark:text-violet-400', activeBg: 'bg-violet-600 border-violet-600 text-white' },
  { key: 'stick bar', dot: 'bg-teal-600', bar: 'bg-teal-600', topBorder: 'border-t-teal-600', text: 'text-teal-600 dark:text-teal-400', activeBg: 'bg-teal-600 border-teal-600 text-white' },
  { key: 'tub', dot: 'bg-sky-500', bar: 'bg-sky-500', topBorder: 'border-t-sky-500', text: 'text-sky-600 dark:text-sky-400', activeBg: 'bg-sky-600 border-sky-600 text-white' }
];

export const getCategoryTheme = (name = '') => {
  const lower = String(name || '').toLowerCase();
  const matched = CATEGORY_PALETTE.find((p) => lower.includes(p.key));
  if (matched) return matched;
  let hash = 0;
  for (let i = 0; i < lower.length; i += 1) hash = (hash * 31 + lower.charCodeAt(i)) % 997;
  return CATEGORY_PALETTE[hash % CATEGORY_PALETTE.length];
};

export const getMinOrderQty = (item) => Math.max(1, Number(item?.minOrderQty || 1));

export const getMoqPill = (minOrderQty, uom = 'pcs') => {
  const moq = Math.max(1, Number(minOrderQty || 1));
  if (moq > 1) {
    return {
      text: `Min. ${moq} ${uom}`,
      cls: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800'
    };
  }
  return {
    text: `Min. 1 ${uom}`,
    cls: 'bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700'
  };
};

export const ORDER_STATUS_META = {
  ORDER_PLACED: {
    label: 'Order Placed',
    shortLabel: 'Order placed',
    cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    pillCls: 'bg-amber-100/90 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
  },
  REQUESTED: {
    label: 'Order Placed',
    shortLabel: 'Order placed',
    cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    pillCls: 'bg-amber-100/90 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
  },
  QUOTATION_SENT: {
    label: 'Price Quote Received',
    shortLabel: 'Quote received',
    cls: 'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800',
    pillCls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300'
  },
  QUOTATION_ACCEPTED: {
    label: 'Accepted • Awaiting SO',
    shortLabel: 'Quote accepted',
    cls: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800',
    pillCls: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300'
  },
  QUOTATION_REJECTED: {
    label: 'Quotation Declined',
    shortLabel: 'Declined',
    cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    pillCls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300'
  },
  ORDER_RECEIVED: {
    label: 'Order Received',
    shortLabel: 'Order received',
    cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800',
    pillCls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300'
  },
  WAITING_FOR_DISPATCH: {
    label: 'Waiting for Dispatch',
    shortLabel: 'Waiting dispatch',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    pillCls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
  },
  ON_PRODUCTION: {
    label: 'Order is on Production',
    shortLabel: 'On production',
    cls: 'bg-orange-50 text-orange-700 border-orange-200 dark:bg-orange-950/50 dark:text-orange-300 dark:border-orange-800',
    pillCls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300'
  },
  SALES_ORDER_RAISED: {
    label: 'Order Received • Ready to Pay',
    shortLabel: 'Order received',
    cls: 'bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-300 dark:border-purple-800',
    pillCls: 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300'
  },
  COURIER_SCHEDULED: {
    label: 'Courier Assigned • Scheduled for Delivery',
    shortLabel: 'Courier assigned',
    cls: 'bg-cyan-50 text-cyan-700 border-cyan-200 dark:bg-cyan-950/50 dark:text-cyan-300 dark:border-cyan-800',
    pillCls: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300'
  },
  OUT_FOR_DELIVERY: {
    label: 'Out for Delivery',
    shortLabel: 'Out for delivery',
    cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
    pillCls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
  },
  DISPATCHED: {
    label: 'Out for Delivery',
    shortLabel: 'Out for delivery',
    cls: 'bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800',
    pillCls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300'
  },
  DELIVERED: {
    label: 'Marked as Delivered',
    shortLabel: 'Delivered',
    cls: 'bg-teal-50 text-teal-700 border-teal-200 dark:bg-teal-950/50 dark:text-teal-300 dark:border-teal-800',
    pillCls: 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300'
  },
  INVOICED: {
    label: 'Delivered & Invoiced',
    shortLabel: 'Delivered',
    cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800',
    pillCls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300'
  },
  CANCELLED: {
    label: 'Cancelled',
    shortLabel: 'Cancelled',
    cls: 'bg-slate-100 text-slate-500 border-slate-200 dark:bg-slate-800 dark:text-slate-400',
    pillCls: 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
  }
};

export function getOrderStageRank(status) {
  if (['DELIVERED', 'INVOICED'].includes(status)) return 6;
  if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(status)) return 5;
  if (status === 'COURIER_SCHEDULED') return 4;
  if (['WAITING_FOR_DISPATCH', 'ON_PRODUCTION'].includes(status)) return 3;
  if (['ORDER_RECEIVED', 'SALES_ORDER_RAISED'].includes(status)) return 2;
  return 1;
}

export function isOrderPaid(order) {
  return Boolean(order?.paymentLocked) || ['PAID', 'SUCCESS'].includes(String(order?.paymentStatus || '').toUpperCase());
}

const round2 = (v) => Number(Number(v || 0).toFixed(2));

/**
 * Pure calculator matching the backend 6% Packing & Delivery Charge (excl. GST)
 * taxed at 18% IGST plus per-rate product GST breakdown.
 */
export function computePortalCartBreakdown(liveCart = []) {
  let productAmount = 0;
  let itemGstTotal = 0;
  const rateBuckets = new Map();

  for (const item of liveCart) {
    const qty = Number(item.quantity || 1);
    const taxable = round2(qty * Number(item.salePrice || 0));
    const rate = Number(item.gstRate ?? 5);
    const tax = round2(taxable * (rate / 100));
    productAmount += taxable;
    itemGstTotal += tax;
    if (rate > 0) {
      rateBuckets.set(rate, round2((rateBuckets.get(rate) || 0) + tax));
    }
  }

  productAmount = round2(productAmount);
  const packingCharges = round2(productAmount * PACKING_DELIVERY_RATE);
  const packingGstAmount = round2(packingCharges * (PACKING_GST_RATE / 100));
  const packingAndProductAmount = round2(productAmount + packingCharges);
  const totalGstTax = round2(itemGstTotal + packingGstAmount);
  const rawTotal = round2(packingAndProductAmount + totalGstTax);
  const grandTotal = Math.round(rawTotal);
  const roundOff = round2(grandTotal - rawTotal);

  const productGstBreakdown = Array.from(rateBuckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([rate, amount]) => ({ rate, amount: round2(amount) }));

  return {
    productAmount,
    packingCharges,
    packingGstRate: PACKING_GST_RATE,
    packingAndProductAmount,
    productGstBreakdown,
    packingGstAmount,
    totalGstTax,
    roundOff,
    grandTotal,
    isAutoSixPercent: true
  };
}

export function getOrderBillingBreakdown(order = {}) {
  if (order.billingBreakdown && typeof order.billingBreakdown === 'object') {
    return order.billingBreakdown;
  }
  const productAmount = round2(order.subtotal || 0);
  const packingCharges = round2(Number(order.packingCharges || 0) + Number(order.deliveryCharges || 0));
  const packingGstRate = Number(order.packingGstRate || PACKING_GST_RATE);
  const packingGstAmount = round2(packingCharges * (packingGstRate / 100));
  const totalGstTax = round2(
    order.gstAmount !== undefined
      ? Number(order.gstAmount || 0)
      : Number(order.cgstAmount || 0) + Number(order.sgstAmount || 0) + Number(order.igstAmount || 0)
  );
  const packingAndProductAmount = round2(productAmount + packingCharges);
  const inferredItemGst = round2(Math.max(0, totalGstTax - packingGstAmount));
  return {
    productAmount,
    packingCharges,
    packingGstRate,
    packingAndProductAmount,
    productGstBreakdown: inferredItemGst > 0 ? [{ rate: 5, amount: inferredItemGst }] : [],
    packingGstAmount,
    totalGstTax,
    roundOff: round2(order.roundOff || 0),
    grandTotal: round2(order.grandTotal || 0)
  };
}

export function canPayOrder(order) {
  if (!order || order.source === 'ERP' || isOrderPaid(order)) return false;
  if (['CANCELLED', 'QUOTATION_REJECTED'].includes(order.status)) return false;
  if (typeof order.canPay === 'boolean') return order.canPay;
  return true;
}
