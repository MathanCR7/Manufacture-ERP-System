import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Ban,
  Banknote,
  BarChart3,
  Bell,
  BellRing,
  BookOpen,
  Box,
  Boxes,
  Briefcase,
  Building2,
  CalendarDays,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Cpu,
  CreditCard,
  Cylinder,
  DatabaseBackup,
  Factory,
  FileBarChart2,
  FileCheck2,
  FilePlus2,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  FolderKanban,
  Gauge,
  Globe,
  Handshake,
  HardDrive,
  HeartPulse,
  Hourglass,
  Landmark,
  Layers,
  LayoutDashboard,
  Link2,
  LineChart,
  MessageSquareQuote,
  MessageSquareHeart,
  Microscope,
  Milk,
  Package,
  PackageCheck,
  PackageMinus,
  PackagePlus,
  Percent,
  PieChart,
  Receipt,
  Repeat2,
  RotateCcw,
  Scale,
  ScrollText,
  Settings,
  ShieldCheck,
  ShoppingBag,
  ShoppingCart,
  SlidersHorizontal,
  Store,
  Tag,
  TestTube2,
  Timer,
  Trash2,
  TrendingUp,
  Truck,
  Undo2,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  Wallet,
  Warehouse,
  Wheat,
  Wrench,
  Zap,
} from 'lucide-react';

const TONE = {
  indigo: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400',
  blue: 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-400',
  sky: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-400',
  cyan: 'bg-cyan-50 text-cyan-600 dark:bg-cyan-500/15 dark:text-cyan-400',
  teal: 'bg-teal-50 text-teal-600 dark:bg-teal-500/15 dark:text-teal-400',
  emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400',
  orange: 'bg-orange-50 text-orange-600 dark:bg-orange-500/15 dark:text-orange-400',
  rose: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400',
  pink: 'bg-pink-50 text-pink-600 dark:bg-pink-500/15 dark:text-pink-400',
  purple: 'bg-purple-50 text-purple-600 dark:bg-purple-500/15 dark:text-purple-400',
  violet: 'bg-violet-50 text-violet-600 dark:bg-violet-500/15 dark:text-violet-400',
  slate: 'bg-slate-100 text-slate-600 dark:bg-slate-700/60 dark:text-slate-300',
};

const iconSpec = (icon, tone) => ({
  icon,
  toneClass: TONE[tone] || TONE.indigo,
});

// Top-level standalone links
export const STANDALONE_ICON_MAP = {
  productionDashboard: iconSpec(Factory, 'orange'),
  labDashboard: iconSpec(FlaskConical, 'purple'),
  inventoryDashboard: iconSpec(Boxes, 'teal'),
  dashboard: iconSpec(LayoutDashboard, 'indigo'),
  calendar: iconSpec(CalendarDays, 'sky'),
  notifications: iconSpec(BellRing, 'rose'),
};

// Top-level group headers & nested submenu headers
export const GROUP_ICON_MAP = {
  dashboards: iconSpec(LayoutDashboard, 'indigo'),
  assetManagement: iconSpec(HardDrive, 'cyan'),
  purchases: iconSpec(ShoppingCart, 'blue'),
  rmOrder: iconSpec(PackagePlus, 'blue'),
  lab: iconSpec(FlaskConical, 'purple'),
  salesAndOrders: iconSpec(ShoppingBag, 'emerald'),
  customerPortalSection: iconSpec(Globe, 'teal'),
  hrm: iconSpec(Users, 'indigo'),
  crm: iconSpec(Handshake, 'violet'),
  crmPipeline: iconSpec(TrendingUp, 'sky'),
  crmActivities: iconSpec(CalendarDays, 'blue'),
  crmCustomers: iconSpec(Users, 'emerald'),
  production: iconSpec(Factory, 'orange'),
  productionTemplateSubmenu: iconSpec(Layers, 'orange'),
  rmStock: iconSpec(Warehouse, 'amber'),
  products: iconSpec(Package, 'indigo'),
  finance: iconSpec(Landmark, 'emerald'),
  expense: iconSpec(Wallet, 'rose'),
  reports: iconSpec(BarChart3, 'violet'),
  companyDirectory: iconSpec(Building2, 'sky'),
  itemSetup: iconSpec(SlidersHorizontal, 'indigo'),
  parties: iconSpec(Users, 'blue'),
  system: iconSpec(ShieldCheck, 'slate'),
};

// Every single sidebar leaf route (exact path match, query stripped via fallback)
export const ITEM_ICON_MAP = {
  // Dashboards
  '/dashboard': iconSpec(Gauge, 'indigo'),
  '/dashboard/executive': iconSpec(Briefcase, 'violet'),
  '/dashboard/lab': iconSpec(Microscope, 'purple'),
  '/dashboard/sales': iconSpec(TrendingUp, 'emerald'),
  '/dashboard/production': iconSpec(Factory, 'orange'),
  '/dashboard/inventory': iconSpec(Boxes, 'amber'),
  '/dashboard/finance': iconSpec(Landmark, 'teal'),
  '/dashboard/hr': iconSpec(UserCheck, 'sky'),
  '/dashboard/maintenance': iconSpec(Wrench, 'cyan'),

  // Purchases
  '/purchase-orders': iconSpec(ShoppingCart, 'blue'),
  '/purchase-quotations': iconSpec(MessageSquareQuote, 'sky'),
  '/grn/upcoming': iconSpec(Truck, 'indigo'),
  '/grn/list': iconSpec(PackageCheck, 'emerald'),
  '/purchase-return/list': iconSpec(Undo2, 'rose'),

  // Asset Management
  '/asset-management/requests': iconSpec(FilePlus2, 'sky'),
  '/asset-management/quotations': iconSpec(MessageSquareQuote, 'blue'),
  '/asset-management/orders': iconSpec(FileText, 'indigo'),
  '/asset-management/grpo': iconSpec(PackageCheck, 'teal'),
  '/asset-management/invoice': iconSpec(Receipt, 'emerald'),
  '/asset-management/register': iconSpec(Cpu, 'cyan'),
  '/asset-management/reports': iconSpec(PieChart, 'violet'),

  // Lab Testing
  '/lab/pending': iconSpec(TestTube2, 'amber'),
  '/lab/results': iconSpec(Microscope, 'purple'),
  '/lab/rm-lab-category': iconSpec(Tag, 'pink'),
  '/lab-inventory/list': iconSpec(FlaskConical, 'violet'),
  '/lab-inventory/use': iconSpec(ClipboardList, 'indigo'),
  '/production/qc-queue': iconSpec(Scale, 'rose'),

  // RM Stock
  '/inventory/health-check': iconSpec(HeartPulse, 'rose'),
  '/rm/stock': iconSpec(Warehouse, 'amber'),
  '/rm/stock/in-out': iconSpec(ArrowLeftRight, 'blue'),
  '/rm/stock/in-out?period=all': iconSpec(ArrowLeftRight, 'blue'),
  '/rm/stock/expiry': iconSpec(Hourglass, 'orange'),
  '/rm/stock/low': iconSpec(AlertTriangle, 'rose'),
  '/rm/stock-adjustment/list': iconSpec(Repeat2, 'cyan'),
  '/waste/raw-material': iconSpec(Trash2, 'rose'),

  // Sales & Order Management
  '/sales/order': iconSpec(FileText, 'blue'),
  '/sales/list': iconSpec(Receipt, 'emerald'),
  '/sales/return': iconSpec(RotateCcw, 'rose'),
  '/sales/billing': iconSpec(Store, 'teal'),

  // Customer Portal
  '/customer-portal-admin': iconSpec(ShoppingBag, 'teal'),
  '/customer-portal-admin/accounts': iconSpec(Link2, 'sky'),

  // HRM Module
  '/hrm': iconSpec(UserCheck, 'indigo'),
  '/hrm/my-space': iconSpec(UserCheck, 'indigo'),
  '/hrm/onboarding': iconSpec(UserPlus, 'emerald'),
  '/hrm/leave-tracker': iconSpec(CalendarDays, 'sky'),
  '/hrm/attendance': iconSpec(Clock, 'violet'),
  '/hrm/time-logs': iconSpec(Timer, 'amber'),
  '/hrm/engagement': iconSpec(MessageSquareHeart, 'pink'),
  '/hrm/operations': iconSpec(SlidersHorizontal, 'teal'),
  '/hrm/reports': iconSpec(FileSpreadsheet, 'blue'),

  // CRM Module
  '/crm': iconSpec(LayoutDashboard, 'violet'),
  '/crm/leads': iconSpec(UserCheck, 'sky'),
  '/crm/accounts': iconSpec(Building2, 'blue'),
  '/crm/contacts': iconSpec(UserCog, 'teal'),
  '/crm/customers': iconSpec(Users, 'emerald'),
  '/crm/deals': iconSpec(Briefcase, 'indigo'),
  '/crm/opportunities': iconSpec(Briefcase, 'indigo'),
  '/crm/documents': iconSpec(FolderKanban, 'amber'),
  '/crm/enquiries': iconSpec(ClipboardList, 'blue'),
  '/crm/activities': iconSpec(Activity, 'sky'),
  '/crm/tasks': iconSpec(ClipboardCheck, 'cyan'),
  '/crm/meetings': iconSpec(CalendarDays, 'blue'),
  '/crm/calls': iconSpec(Activity, 'emerald'),

  // Production
  '/production/standard': iconSpec(Factory, 'orange'),
  '/production/masters/base': iconSpec(Milk, 'amber'),
  '/production/templates': iconSpec(Layers, 'violet'),
  '/production/requirements': iconSpec(Zap, 'amber'),

  // Product Stock
  '/products/stock': iconSpec(Package, 'indigo'),
  '/products/low-stock': iconSpec(AlertTriangle, 'rose'),
  '/products/stock-adjustment/list': iconSpec(Repeat2, 'cyan'),

  // Finance & Accounts
  '/finance': iconSpec(Landmark, 'emerald'),
  '/finance/documents': iconSpec(FolderKanban, 'blue'),
  '/finance/ledger': iconSpec(BookOpen, 'indigo'),
  '/finance/bank-statement': iconSpec(FileSpreadsheet, 'teal'),
  '/finance/gst': iconSpec(FileCheck2, 'purple'),
  '/finance/gst-ledger': iconSpec(ScrollText, 'violet'),
  '/finance/bank-master': iconSpec(Banknote, 'emerald'),

  // Expenses
  '/finance/expenses': iconSpec(CreditCard, 'rose'),
  '/setup/expense-master': iconSpec(Wallet, 'pink'),

  // Company Directory
  '/company-directory': iconSpec(Building2, 'sky'),
  '/company-directory/req-form': iconSpec(ClipboardCheck, 'blue'),

  // Parties
  '/parties/customers': iconSpec(Users, 'emerald'),
  '/parties/suppliers': iconSpec(Handshake, 'blue'),
  '/admin/users': iconSpec(UserCog, 'indigo'),

  // Item Setup
  '/setup/rm-category': iconSpec(Tag, 'amber'),
  '/setup/raw-material': iconSpec(Wheat, 'orange'),
  '/setup/non-inventory': iconSpec(Ban, 'slate'),
  '/setup/product-category': iconSpec(Layers, 'violet'),
  '/setup/product': iconSpec(Box, 'indigo'),
  '/setup/mould-master': iconSpec(Cpu, 'cyan'),
  '/setup/bulk-storage-unit': iconSpec(Cylinder, 'teal'),

  // Reports & Analytics
  '/reports/overall': iconSpec(Globe, 'indigo'),
  '/reports/rawmaterialsreports': iconSpec(Wheat, 'amber'),
  '/reports/lab-reports': iconSpec(FlaskConical, 'purple'),
  '/reports/production-reports': iconSpec(FileBarChart2, 'orange'),
  '/reports/product-stock': iconSpec(Package, 'blue'),
  '/reports/sales_reports': iconSpec(TrendingUp, 'emerald'),
  '/reports/product-performance': iconSpec(BarChart3, 'cyan'),
  '/reports/purchase-vendor': iconSpec(Truck, 'sky'),
  '/reports/wastage-loss': iconSpec(PackageMinus, 'rose'),
  '/reports/stock-aging': iconSpec(Clock, 'orange'),
  '/reports/operator-productivity': iconSpec(Activity, 'teal'),
  '/reports/profitability': iconSpec(LineChart, 'emerald'),

  // System Config
  '/setup/tax': iconSpec(Percent, 'violet'),
  '/audit-logs': iconSpec(ScrollText, 'slate'),
  '/admin/system-logs': iconSpec(FileText, 'indigo'),
  '/admin/notifications-audit': iconSpec(Bell, 'amber'),
  '/admin/backups': iconSpec(DatabaseBackup, 'cyan'),
};

export const getGroupIconSpec = (id, fallbackIcon) =>
  GROUP_ICON_MAP[id] || iconSpec(fallbackIcon || Settings, 'indigo');

export const getStandaloneIconSpec = (id, fallbackIcon) =>
  STANDALONE_ICON_MAP[id] || iconSpec(fallbackIcon || LayoutDashboard, 'indigo');

export const getItemIconSpec = (path) => {
  if (!path) return iconSpec(FileText, 'slate');
  if (ITEM_ICON_MAP[path]) return ITEM_ICON_MAP[path];
  const clean = path.split('?')[0].split('#')[0];
  return ITEM_ICON_MAP[clean] || iconSpec(FileText, 'slate');
};

// Strips leading emoji prefix so crisp vector icons replace mixed OS emojis in the sidebar
export const stripLeadingEmoji = (label) => {
  if (!label) return '';
  const cleaned = String(label)
    .replace(/^(?:\p{Extended_Pictographic}|\p{Emoji_Presentation}|\uFE0F|\u200D|[\u2600-\u27BF]|\u20E3|\s)+/u, '')
    .trim();
  return cleaned || String(label).trim();
};
