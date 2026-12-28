import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  RefreshCw,
  IndianRupee,
  Check,
  Hourglass,
  Download,
  Search,
  ChevronUp,
  ChevronDown,
  Table2,
  BarChart3,
  SlidersHorizontal,
  RotateCcw,
  AlertTriangle,
} from 'lucide-react';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
} from 'recharts';
import { api, getApiError } from '../lib/api';
import { downloadCsv, formatINR } from '../lib/format';
import { Badge } from '../components/Badge';
import { SearchableSelect } from '../components/SearchableSelect';
import { useToast } from '../context/ToastContext';
import { useTheme } from '../context/ThemeContext';

const ROLE_COLORS = ['#6d28d9', '#2563eb', '#10b981', '#94a3b8', '#f59e0b', '#ec4899', '#06b6d4', '#84cc16'];

const CYCLE_ORDER = [
  { key: 'MONTHLY', label: 'Monthly', months: 1 },
  { key: 'QUARTERLY', label: 'Quarterly', months: 3 },
  { key: 'HALF_YEARLY', label: 'Half-yearly', months: 6 },
  { key: 'YEARLY', label: 'Yearly', months: 12 },
  { key: 'TWO_YEARLY', label: '2 years', months: 24 },
  { key: 'THREE_YEARLY', label: '3 years', months: 36 },
];

const FALLBACK_DISCOUNT_PCT = {
  MONTHLY: 0,
  QUARTERLY: 3,
  HALF_YEARLY: 6,
  YEARLY: 12,
  TWO_YEARLY: 18,
  THREE_YEARLY: 22,
};

function toYMKey(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function toISODateUTC(value) {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toISOString().slice(0, 10);
}

function ymToLabel(ym) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1, 1));
  return d.toLocaleDateString('en-US', { month: 'short', year: '2-digit', timeZone: 'UTC' });
}

function shiftYM(year, monthIdx, delta) {
  const d = new Date(Date.UTC(year, monthIdx + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function getPeriodKeys(period, invoices, payments, groupBy) {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();

  if (period === 'this_month') return [shiftYM(y, m, 0)];
  if (period === 'last_6') return Array.from({ length: 6 }, (_, i) => shiftYM(y, m, i - 5));
  if (period === 'next_3') return Array.from({ length: 4 }, (_, i) => shiftYM(y, m, i));
  if (period === 'this_year') return Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
  if (period === 'all') {
    const keys = new Set([shiftYM(y, m, 0)]);
    invoices.forEach((inv) => {
      const k = toYMKey(inv[groupBy] || inv.periodStart);
      if (k) keys.add(k);
    });
    if (groupBy === 'issueDate') {
      payments.forEach((p) => {
        const k = toYMKey(p.paymentDate);
        if (k) keys.add(k);
      });
    }
    return [...keys].sort();
  }
  // Default: this + next 3 months (4 buckets)
  return Array.from({ length: 4 }, (_, i) => shiftYM(y, m, i));
}

function invoiceBadgeTone(status) {
  switch (String(status || '').toUpperCase()) {
    case 'PAID':
    case 'ACTIVE':
      return 'green';
    case 'UNPAID':
    case 'PARTIAL':
    case 'SCHEDULED':
      return 'amber';
    case 'SUSPENDED':
    case 'INACTIVE':
      return 'red';
    default:
      return 'slate';
  }
}

function formatAxisINR(v) {
  const n = Number(v || 0);
  if (n === 0) return '₹0';
  if (n >= 100000) return `₹${(n / 100000).toFixed(n % 100000 === 0 ? 0 : 1)}L`;
  if (n >= 1000) {
    const k = n / 1000;
    return `₹${Number.isInteger(k) ? k : k.toFixed(1)}k`;
  }
  return `₹${n}`;
}

function SortIcon({ active, dir }) {
  if (!active) return null;
  return dir === 'asc' ? (
    <ChevronUp className="ml-0.5 inline h-3 w-3 text-slate-500" />
  ) : (
    <ChevronDown className="ml-0.5 inline h-3 w-3 text-slate-500" />
  );
}

function sortRows(rows, key, dir, getter) {
  const mult = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = getter ? getter(a, key) : a[key];
    const vb = getter ? getter(b, key) : b[key];
    if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * mult;
    return String(va ?? '').localeCompare(String(vb ?? ''), undefined, { numeric: true }) * mult;
  });
}

function formatClock(iso) {
  const d = iso ? new Date(iso) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

export function DashboardPage() {
  const { isDark } = useTheme();
  const { showToast } = useToast();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showChartTable, setShowChartTable] = useState(false);
  const [showMoreFilters, setShowMoreFilters] = useState(false);
  const [expandAllRoles, setExpandAllRoles] = useState(false);

  // Global dashboard filters
  const [period, setPeriod] = useState('this_next_3');
  const [groupBy, setGroupBy] = useState('periodStart');
  const [companyId, setCompanyId] = useState('');
  const [search, setSearch] = useState('');
  const [userStatus, setUserStatus] = useState('');
  const [invoiceStatus, setInvoiceStatus] = useState('');
  const [erpId, setErpId] = useState('');
  const [roleNameFilter, setRoleNameFilter] = useState('');

  // Table sort & pagination states
  const [companySort, setCompanySort] = useState({ key: 'name', dir: 'asc' });
  const [invoiceSort, setInvoiceSort] = useState({ key: 'invoiceNumber', dir: 'asc' });
  const [userSort, setUserSort] = useState({ key: 'fullName', dir: 'asc' });
  const [userPage, setUserPage] = useState(1);
  const userPageSize = 7;

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.get('/dashboard');
      setData(res.data);
    } catch (err) {
      showToast(getApiError(err, 'Failed to load dashboard'), 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const resetFilters = () => {
    setPeriod('this_next_3');
    setGroupBy('periodStart');
    setCompanyId('');
    setSearch('');
    setUserStatus('');
    setInvoiceStatus('');
    setErpId('');
    setRoleNameFilter('');
    setUserPage(1);
  };

  const toggleSort = (state, setter, key) => {
    setter(state.key === key ? { key, dir: state.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' });
  };

  const computed = useMemo(() => {
    if (!data) return null;

    const now = new Date();
    const todayUTC = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const in7DaysUTC = todayUTC + 7 * 86400000;
    const thisYM = shiftYM(now.getUTCFullYear(), now.getUTCMonth(), 0);
    const lastYM = shiftYM(now.getUTCFullYear(), now.getUTCMonth(), -1);
    const q = search.trim().toLowerCase();
    const gstPercent = Number(data.meta?.gstPercent ?? 18);

    const allCompanies = data.companies || [];
    const allInvoices = data.invoices || [];
    const allPayments = data.payments || [];
    const allUsers = data.userReport || [];

    const periodKeys = getPeriodKeys(period, allInvoices, allPayments, groupBy);
    const periodSet = new Set(periodKeys);

    // Company filter applies to everything
    const scopedCompanies = companyId ? allCompanies.filter((c) => c.id === companyId) : allCompanies;
    const scopedInvoicesAll = allInvoices.filter((inv) => {
      if (companyId && inv.customerId !== companyId) return false;
      if (invoiceStatus && inv.status !== invoiceStatus) return false;
      if (q) {
        const hay = `${inv.invoiceNumber} ${inv.customerName} ${inv.status} ${inv.billingCycle}`.toLowerCase();
        // If query doesn't match invoice fields, still keep invoice unless user typed an invoice-like or company query that fails
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const companyInvoicesBase = companyId ? allInvoices.filter((i) => i.customerId === companyId) : allInvoices;
    const companyPaymentsBase = companyId ? allPayments.filter((p) => p.customerId === companyId) : allPayments;

    // Invoices within selected period (excluding VOID/DRAFT for financial KPIs & charts)
    const activePeriodInvoices = companyInvoicesBase.filter((inv) => {
      if (inv.status === 'VOID' || inv.status === 'DRAFT') return false;
      const k = toYMKey(inv[groupBy] || inv.periodStart);
      return k && periodSet.has(k);
    });

    const billedInPeriodPaise = activePeriodInvoices.reduce((s, i) => s + Number(i.totalPaise || 0), 0);
    const collectedInPeriodPaise =
      groupBy === 'issueDate'
        ? companyPaymentsBase
            .filter((p) => periodSet.has(toYMKey(p.paymentDate)))
            .reduce((s, p) => s + Number(p.amountPaise || 0), 0)
        : activePeriodInvoices.reduce((s, i) => s + Number(i.paidPaise || 0), 0);
    const outstandingInPeriodPaise = activePeriodInvoices.reduce(
      (s, i) => s + Math.max(0, Number(i.totalPaise || 0) - Number(i.paidPaise || 0)),
      0
    );
    const overdueInPeriodPaise = activePeriodInvoices
      .filter((i) => i.balancePaise > 0 && new Date(i.dueDate).getTime() < todayUTC)
      .reduce((s, i) => s + Number(i.balancePaise || 0), 0);
    const collectionPct = billedInPeriodPaise > 0 ? Math.round((collectedInPeriodPaise / billedInPeriodPaise) * 100) : 0;

    // Billed vs collected chart buckets
    const buckets = periodKeys.map((key) => ({
      key,
      month: ymToLabel(key),
      billedPaise: 0,
      collectedPaise: 0,
    }));
    const bucketMap = new Map(buckets.map((b) => [b.key, b]));

    for (const inv of activePeriodInvoices) {
      const k = toYMKey(inv[groupBy] || inv.periodStart);
      const b = bucketMap.get(k);
      if (b) {
        b.billedPaise += Number(inv.totalPaise || 0);
        if (groupBy !== 'issueDate') {
          b.collectedPaise += Number(inv.paidPaise || 0);
        }
      }
    }
    if (groupBy === 'issueDate') {
      for (const p of companyPaymentsBase) {
        const k = toYMKey(p.paymentDate);
        const b = bucketMap.get(k);
        if (b) b.collectedPaise += Number(p.amountPaise || 0);
      }
    }

    const chartData = buckets.map((b) => ({
      key: b.key,
      month: b.month,
      Billed: Number((b.billedPaise / 100).toFixed(2)),
      Collected: Number((b.collectedPaise / 100).toFixed(2)),
      billedPaise: b.billedPaise,
      collectedPaise: b.collectedPaise,
    }));

    // Filtered users
    const filteredUsers = allUsers.filter((u) => {
      if (companyId && u.companyId !== companyId) return false;
      if (userStatus && u.status !== userStatus) return false;
      if (erpId && !(u.erpRoles || []).some((r) => r.erpId === erpId)) return false;
      if (roleNameFilter) {
        const matchRole =
          u.primaryRoleName === roleNameFilter || (u.erpRoles || []).some((r) => r.roleName === roleNameFilter);
        if (!matchRole) return false;
      }
      if (q) {
        const hay = [
          u.fullName,
          u.email,
          u.phone,
          u.companyName,
          u.primaryRoleName,
          ...(u.erpRoles || []).map((r) => `${r.erpName} ${r.roleName} ${r.externalUserId}`),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // User & seat metrics scoped to selected company (or company + ERP/role filters)
    const metricUsers = allUsers.filter((u) => {
      if (companyId && u.companyId !== companyId) return false;
      if (erpId && !(u.erpRoles || []).some((r) => r.erpId === erpId)) return false;
      if (roleNameFilter) {
        const matchRole =
          u.primaryRoleName === roleNameFilter || (u.erpRoles || []).some((r) => r.roleName === roleNameFilter);
        if (!matchRole) return false;
      }
      return true;
    });

    const activeUsersCount = metricUsers.filter((u) => u.status === 'ACTIVE').length;
    const scheduledUsersCount = metricUsers.filter((u) => u.status === 'SCHEDULED').length;
    const inactiveUsersCount = metricUsers.filter((u) => u.status === 'INACTIVE').length;
    const billableUsers = metricUsers.filter((u) => u.status !== 'INACTIVE' && Number(u.monthlyChargePaise || 0) >= 0 && (u.erpRoles || []).some((r) => r.isActive));
    const totalSeatLimit = scopedCompanies.reduce((s, c) => s + Number(c.userLimit || 0), 0);
    const seatsUsed = scopedCompanies.reduce((s, c) => s + Number(c.activeUsers || 0), 0);

    // MRR for selected scope
    const mrrPaise =
      !erpId && !roleNameFilter
        ? scopedCompanies.reduce((s, c) => s + Number(c.mrrPaise || 0), 0)
        : billableUsers.reduce((s, u) => s + Number(u.monthlyChargePaise || 0), 0);
    const mrrWithGstPaise = Math.round(mrrPaise * (1 + gstPercent / 100));

    // Revenue by role (active billable users in scope)
    const roleTotalsMap = new Map();
    for (const u of billableUsers) {
      const rName = u.primaryRoleName && u.primaryRoleName !== '-' ? u.primaryRoleName : u.erpRoles?.[0]?.roleName || 'Unassigned';
      const entry = roleTotalsMap.get(rName) || { name: rName, users: 0, amountPaise: 0 };
      entry.users += 1;
      entry.amountPaise += Number(u.monthlyChargePaise || 0);
      roleTotalsMap.set(rName, entry);
    }
    const allRoleSlices = [...roleTotalsMap.values()]
      .sort((a, b) => b.amountPaise - a.amountPaise || b.users - a.users || a.name.localeCompare(b.name))
      .map((s, idx) => ({
        ...s,
        value: Number((s.amountPaise / 100).toFixed(2)),
        fill: ROLE_COLORS[idx % ROLE_COLORS.length],
      }));

    // Compact legend (top 3 + grouped remaining, matching design)
    const compactRoleLegend =
      allRoleSlices.length > 4 && !expandAllRoles
        ? [
            ...allRoleSlices.slice(0, 3),
            {
              name: `${allRoleSlices.length - 3} other roles`,
              users: allRoleSlices.slice(3).reduce((s, r) => s + r.users, 0),
              amountPaise: allRoleSlices.slice(3).reduce((s, r) => s + r.amountPaise, 0),
              fill: ROLE_COLORS[3],
              isGrouped: true,
            },
          ]
        : allRoleSlices;

    // Donut data matches grouped legend visually when collapsed
    const donutSlices = compactRoleLegend.map((r) => ({
      name: r.name,
      value: Math.max(0, Number((r.amountPaise / 100).toFixed(2))),
      users: r.users,
      amountPaise: r.amountPaise,
      fill: r.fill,
    }));

    // Needs attention (scoped to company)
    const openCompanyInvoices = companyInvoicesBase.filter((i) => i.status === 'UNPAID' || i.status === 'PARTIAL');
    const overdueList = openCompanyInvoices.filter((i) => new Date(i.dueDate).getTime() < todayUTC);
    const dueIn7List = openCompanyInvoices.filter((i) => {
      const t = new Date(i.dueDate).getTime();
      return t >= todayUTC && t <= in7DaysUTC;
    });
    const futureBilledList = openCompanyInvoices.filter((i) => new Date(i.periodStart).getTime() > todayUTC);
    const renewalsList = scopedCompanies.filter(
      (c) => c.status === 'ACTIVE' && new Date(c.nextBillingDate).getTime() <= in7DaysUTC
    );
    const suspendedList = scopedCompanies.filter((c) => c.status === 'SUSPENDED');
    const expiredList = (data.expiredCompanies || []).filter((e) => !companyId || e.customerId === companyId);

    // This month vs last month
    const billedThisMonthPaise = companyInvoicesBase
      .filter((i) => i.status !== 'VOID' && i.status !== 'DRAFT' && toYMKey(i[groupBy] || i.periodStart) === thisYM)
      .reduce((s, i) => s + Number(i.totalPaise || 0), 0);
    const billedLastMonthPaise = companyInvoicesBase
      .filter((i) => i.status !== 'VOID' && i.status !== 'DRAFT' && toYMKey(i[groupBy] || i.periodStart) === lastYM)
      .reduce((s, i) => s + Number(i.totalPaise || 0), 0);

    const collectedThisMonthPaise =
      groupBy === 'issueDate'
        ? companyPaymentsBase.filter((p) => toYMKey(p.paymentDate) === thisYM).reduce((s, p) => s + Number(p.amountPaise || 0), 0)
        : companyInvoicesBase
            .filter((i) => i.status !== 'VOID' && i.status !== 'DRAFT' && toYMKey(i[groupBy] || i.periodStart) === thisYM)
            .reduce((s, i) => s + Number(i.paidPaise || 0), 0);
    const collectedLastMonthPaise =
      groupBy === 'issueDate'
        ? companyPaymentsBase.filter((p) => toYMKey(p.paymentDate) === lastYM).reduce((s, p) => s + Number(p.amountPaise || 0), 0)
        : companyInvoicesBase
            .filter((i) => i.status !== 'VOID' && i.status !== 'DRAFT' && toYMKey(i[groupBy] || i.periodStart) === lastYM)
            .reduce((s, i) => s + Number(i.paidPaise || 0), 0);

    // Billing cycle savings from live DB discountSlabs
    const slabPctMap = new Map((data.discountSlabs || []).map((s) => [s.billingCycle, Number(s.value || 0)]));
    const cycleSavings = CYCLE_ORDER.map((c) => {
      const pct = slabPctMap.has(c.key) ? slabPctMap.get(c.key) : FALLBACK_DISCOUNT_PCT[c.key] ?? 0;
      const grossPaise = mrrPaise * c.months;
      const netPaise = Math.round(grossPaise * (1 - pct / 100));
      return { ...c, discountPct: pct, netPaise, savedPaise: grossPaise - netPaise };
    });

    // Company comparison enriched with period totals
    const companyRows = scopedCompanies.map((c) => {
      const cInv = companyInvoicesBase.filter((i) => {
        if (i.customerId !== c.id || i.status === 'VOID' || i.status === 'DRAFT') return false;
        const k = toYMKey(i[groupBy] || i.periodStart);
        return k && periodSet.has(k);
      });
      const billed = cInv.reduce((s, i) => s + Number(i.totalPaise || 0), 0);
      const collected =
        groupBy === 'issueDate'
          ? companyPaymentsBase
              .filter((p) => p.customerId === c.id && periodSet.has(toYMKey(p.paymentDate)))
              .reduce((s, p) => s + Number(p.amountPaise || 0), 0)
          : cInv.reduce((s, i) => s + Number(i.paidPaise || 0), 0);
      const outstanding = cInv.reduce((s, i) => s + Math.max(0, Number(i.totalPaise || 0) - Number(i.paidPaise || 0)), 0);
      return {
        ...c,
        billedPaise: billed,
        collectedPaise: collected,
        outstandingPaise: outstanding,
      };
    });

    return {
      gstPercent,
      chartData,
      maxChartValue: chartData.reduce((m, r) => Math.max(m, r.Billed, r.Collected), 0),
      mrrPaise,
      mrrWithGstPaise,
      billedInPeriodPaise,
      billedInvoicesCount: activePeriodInvoices.length,
      collectedInPeriodPaise,
      collectionPct,
      outstandingInPeriodPaise,
      overdueInPeriodPaise,
      activeUsersCount,
      billableUsersCount: billableUsers.length,
      inactiveUsersCount,
      scheduledUsersCount,
      companiesCount: scopedCompanies.length,
      seatsUsed,
      totalSeatLimit,
      allRoleSlices,
      compactRoleLegend,
      donutSlices,
      needsAttention: {
        overdueCount: overdueList.length,
        overduePaise: overdueList.reduce((s, i) => s + Number(i.balancePaise || 0), 0),
        dueIn7Count: dueIn7List.length,
        dueIn7Paise: dueIn7List.reduce((s, i) => s + Number(i.balancePaise || 0), 0),
        renewalsCount: renewalsList.length,
        renewalsText: renewalsList.length ? renewalsList.map((r) => r.name).join(', ') : 'None',
        futureCount: futureBilledList.length,
        futurePaise: futureBilledList.reduce((s, i) => s + Number(i.balancePaise || 0), 0),
        suspendedCount: suspendedList.length,
        expiredCount: expiredList.length,
      },
      mom: {
        billedThisMonthPaise,
        billedLastMonthPaise,
        billedMax: Math.max(1, billedThisMonthPaise, billedLastMonthPaise),
        collectedThisMonthPaise,
        collectedLastMonthPaise,
        collectedMax: Math.max(1, collectedThisMonthPaise, collectedLastMonthPaise),
      },
      cycleSavings,
      companyRows,
      invoicesList: scopedInvoicesAll,
      filteredUsers,
    };
  }, [data, period, groupBy, companyId, search, userStatus, invoiceStatus, erpId, roleNameFilter, expandAllRoles]);

  const handleExportCsv = () => {
    const rows = (computed?.filteredUsers || []).map((u) => [
      u.fullName,
      u.email,
      u.companyName,
      (u.erpRoles || []).map((r) => r.erpName).join(' | '),
      (u.erpRoles || []).map((r) => `${r.roleName} (ID:${r.externalUserId})`).join(' | '),
      u.status,
      u.inactiveFrom || '',
      u.billingCycle,
      (Number(u.monthlyChargePaise || 0) / 100).toFixed(2),
    ]);
    downloadCsv(
      `erp-billing-users-${new Date().toISOString().slice(0, 10)}.csv`,
      ['Name', 'Email', 'Company', 'ERP', 'Role & External ID', 'Status', 'Inactive From (IST)', 'Billing Cycle', 'Charge / Cycle (INR)'],
      rows
    );
    showToast(`Exported ${rows.length} user(s) to CSV`);
  };

  if (loading && !data) {
    return (
      <div className="space-y-4">
        <div className="h-24 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
        <div className="h-80 animate-pulse rounded-2xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  if (!computed) return null;

  const sortedCompanies = sortRows(computed.companyRows, companySort.key, companySort.dir);
  const sortedInvoices = sortRows(computed.invoicesList, invoiceSort.key, invoiceSort.dir);
  const sortedUsers = sortRows(computed.filteredUsers, userSort.key, userSort.dir, (u, k) => {
    if (k === 'erpName') return u.erpRoles?.[0]?.erpName || '';
    if (k === 'roleName') return u.primaryRoleName || '';
    return u[k];
  });

  const totalUserPages = Math.max(1, Math.ceil(sortedUsers.length / userPageSize));
  const safeUserPage = Math.min(userPage, totalUserPages);
  const pagedUsers = sortedUsers.slice((safeUserPage - 1) * userPageSize, safeUserPage * userPageSize);
  const userStart = sortedUsers.length === 0 ? 0 : (safeUserPage - 1) * userPageSize + 1;
  const userEnd = Math.min(sortedUsers.length, safeUserPage * userPageSize);
  const seatPct = computed.totalSeatLimit > 0 ? Math.min(100, Math.round((computed.seatsUsed / computed.totalSeatLimit) * 100)) : 0;

  return (
    <div className="space-y-4">
      {/* 1. Hero Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-gradient-to-r from-[#0f172a] via-[#1e1b4b] to-[#4f46e5] px-6 py-5 text-white shadow-md">
        <div>
          <h2 className="text-xl font-bold tracking-tight sm:text-2xl">Portfolio overview</h2>
          <p className="mt-0.5 text-xs text-indigo-100/85 sm:text-sm">
            Licensing, revenue and access alerts across all connected ERPs
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3.5 py-1.5 text-xs font-medium text-white backdrop-blur transition hover:bg-white/20"
          title="Refresh live data"
        >
          <span className={`h-2 w-2 rounded-full bg-emerald-400 ${loading ? 'animate-ping' : 'animate-pulse'}`} />
          Live &bull; updated {formatClock(data?.meta?.updatedAt)}
        </button>
      </div>

      {/* 2. Global Filter Bar */}
      <div className="card p-3.5 sm:p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-44">
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">Period</label>
            <SearchableSelect
              aria-label="Period"
              className="input-field w-full py-1.5 text-xs font-medium"
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
            >
              <option value="this_next_3">This + next 3 months</option>
              <option value="this_month">This month</option>
              <option value="last_6">Last 6 months</option>
              <option value="next_3">Next 3 months</option>
              <option value="this_year">This year</option>
              <option value="all">All time</option>
            </SearchableSelect>
          </div>
          <div className="w-full sm:w-40">
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">Group bills by</label>
            <SearchableSelect
              aria-label="Group bills by"
              className="input-field w-full py-1.5 text-xs font-medium"
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value)}
            >
              <option value="periodStart">Service period</option>
              <option value="issueDate">Issue date</option>
              <option value="dueDate">Due date</option>
            </SearchableSelect>
          </div>
          <div className="w-full sm:w-44">
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">Company</label>
            <SearchableSelect
              aria-label="Company"
              className="input-field w-full py-1.5 text-xs font-medium"
              value={companyId}
              onChange={(e) => {
                setCompanyId(e.target.value);
                setUserPage(1);
              }}
            >
              <option value="">All</option>
              {(data?.companyOptions || []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SearchableSelect>
          </div>
          <div className="min-w-[200px] flex-1">
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">Search</label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setUserPage(1);
                }}
                placeholder="Name, email, role, invoice"
                className="input-field py-1.5 pl-8 text-xs"
              />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowMoreFilters((v) => !v)}
              className={`btn-secondary px-3 py-1.5 text-xs font-semibold ${
                showMoreFilters ? 'border-indigo-400 text-indigo-700 dark:border-indigo-500 dark:text-indigo-300' : ''
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              More filters
            </button>
            <button type="button" onClick={resetFilters} className="btn-secondary px-3 py-1.5 text-xs">
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
          </div>
        </div>

        {showMoreFilters && (
          <div className="mt-3 grid gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">User status</label>
              <SearchableSelect
                className="input-field w-full py-1.5 text-xs"
                value={userStatus}
                onChange={(e) => {
                  setUserStatus(e.target.value);
                  setUserPage(1);
                }}
              >
                <option value="">All statuses</option>
                <option value="ACTIVE">Active</option>
                <option value="SCHEDULED">Scheduled inactive</option>
                <option value="INACTIVE">Inactive</option>
              </SearchableSelect>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">Invoice status</label>
              <SearchableSelect
                className="input-field w-full py-1.5 text-xs"
                value={invoiceStatus}
                onChange={(e) => setInvoiceStatus(e.target.value)}
              >
                <option value="">All invoices</option>
                <option value="PAID">Paid</option>
                <option value="UNPAID">Unpaid</option>
                <option value="PARTIAL">Partial</option>
                <option value="VOID">Void</option>
              </SearchableSelect>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">ERP hosting</label>
              <SearchableSelect
                className="input-field w-full py-1.5 text-xs"
                value={erpId}
                onChange={(e) => {
                  setErpId(e.target.value);
                  setUserPage(1);
                }}
              >
                <option value="">All ERPs</option>
                {(data?.usersPerErp || []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </SearchableSelect>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-500">Role</label>
              <SearchableSelect
                className="input-field w-full py-1.5 text-xs"
                value={roleNameFilter}
                onChange={(e) => {
                  setRoleNameFilter(e.target.value);
                  setUserPage(1);
                }}
              >
                <option value="">All roles</option>
                {(data?.roles || []).map((r) => (
                  <option key={r.id} value={r.name}>
                    {r.name}
                  </option>
                ))}
              </SearchableSelect>
            </div>
          </div>
        )}
      </div>

      {/* 3. 4 Vibrant Gradient KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Link
          to="/billing"
          className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#4f46e5] to-[#7c3aed] p-5 text-white shadow-sm transition hover:brightness-105"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-indigo-100">Monthly recurring revenue</div>
              <div className="tabular-nums mt-1.5 text-3xl font-extrabold tracking-tight">
                {formatINR(computed.mrrPaise)}
              </div>
              <div className="mt-1.5 text-xs text-indigo-100/90">
                {formatINR(computed.mrrWithGstPaise)} with GST
              </div>
            </div>
            <div className="rounded-xl bg-white/15 p-2.5 backdrop-blur">
              <RefreshCw className="h-4 w-4" />
            </div>
          </div>
        </Link>

        <Link
          to="/billing"
          className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1d4ed8] to-[#3b82f6] p-5 text-white shadow-sm transition hover:brightness-105"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-blue-100">Billed in period</div>
              <div className="tabular-nums mt-1.5 text-3xl font-extrabold tracking-tight">
                {formatINR(computed.billedInPeriodPaise)}
              </div>
              <div className="mt-1.5 text-xs text-blue-100/90">
                {computed.billedInvoicesCount} invoice{computed.billedInvoicesCount === 1 ? '' : 's'}
              </div>
            </div>
            <div className="rounded-xl bg-white/15 p-2.5 backdrop-blur">
              <IndianRupee className="h-4 w-4" />
            </div>
          </div>
        </Link>

        <Link
          to="/payments"
          className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#047857] to-[#10b981] p-5 text-white shadow-sm transition hover:brightness-105"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-emerald-100">Collected in period</div>
              <div className="tabular-nums mt-1.5 text-3xl font-extrabold tracking-tight">
                {formatINR(computed.collectedInPeriodPaise)}
              </div>
              <div className="mt-1.5 text-xs text-emerald-100/90">
                {computed.collectionPct}% of billed
              </div>
            </div>
            <div className="rounded-xl bg-white/15 p-2.5 backdrop-blur">
              <Check className="h-4 w-4" />
            </div>
          </div>
        </Link>

        <Link
          to="/payment-advice"
          className="group relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#b45309] to-[#ea580c] p-5 text-white shadow-sm transition hover:brightness-105"
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-medium text-amber-100">Outstanding</div>
              <div className="tabular-nums mt-1.5 text-3xl font-extrabold tracking-tight">
                {formatINR(computed.outstandingInPeriodPaise)}
              </div>
              <div className="mt-1.5 text-xs text-amber-100/90">
                {formatINR(computed.overdueInPeriodPaise)} overdue
              </div>
            </div>
            <div className="rounded-xl bg-white/15 p-2.5 backdrop-blur">
              <Hourglass className="h-4 w-4" />
            </div>
          </div>
        </Link>
      </div>

      {/* 4. Compact User Metrics & Seat Utilization Strip */}
      <div className="card flex flex-wrap items-center justify-between gap-4 px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-600">
          <div className="flex items-baseline gap-1.5">
            <strong className="tabular-nums text-base font-bold text-slate-900">{computed.activeUsersCount}</strong>
            <span>Active users</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <strong className="tabular-nums text-base font-bold text-slate-900">{computed.billableUsersCount}</strong>
            <span>Billable users</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <strong className="tabular-nums text-base font-bold text-slate-900">{computed.inactiveUsersCount}</strong>
            <span>Inactive users</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <strong className="tabular-nums text-base font-bold text-slate-900">{computed.scheduledUsersCount}</strong>
            <span>Scheduled inactive</span>
          </div>
          <div className="flex items-baseline gap-1.5">
            <strong className="tabular-nums text-base font-bold text-slate-900">{computed.companiesCount}</strong>
            <span>Companies</span>
          </div>
        </div>

        <div className="flex w-full items-center gap-3 sm:w-auto sm:min-w-[240px]">
          <span className="whitespace-nowrap text-xs text-slate-500">Seats used</span>
          <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-blue-600 to-indigo-500 transition-all"
              style={{ width: `${seatPct}%` }}
            />
          </div>
          <span className="tabular-nums whitespace-nowrap text-xs font-bold text-slate-900">
            {computed.seatsUsed} / {computed.totalSeatLimit || '∞'}
          </span>
        </div>
      </div>

      {/* 5. Charts Row: Billed vs collected (8) + Revenue by role (4) */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="card p-5 lg:col-span-8">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Billed vs collected</h3>
              <p className="text-xs text-slate-500">
                Including GST. Void and draft invoices are left out.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowChartTable((v) => !v)}
              className="btn-secondary px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300"
            >
              {showChartTable ? <BarChart3 className="h-3.5 w-3.5" /> : <Table2 className="h-3.5 w-3.5" />}
              {showChartTable ? 'Show chart' : 'Show table'}
            </button>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-4 text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#2563eb]" />
                Billed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-[#10b981]" />
                Collected
              </span>
            </div>
            <span className="text-[11px] font-medium text-slate-500">Point at a month for figures</span>
          </div>

          {showChartTable ? (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 font-semibold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Month</th>
                    <th className="px-3 py-2 text-right">Billed</th>
                    <th className="px-3 py-2 text-right">Collected</th>
                    <th className="px-3 py-2 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {computed.chartData.map((r) => (
                    <tr key={r.key}>
                      <td className="px-3 py-2 font-medium text-slate-900">{r.month}</td>
                      <td className="px-3 py-2 text-right tabular-nums text-blue-700 dark:text-blue-400">
                        {formatINR(r.billedPaise)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatINR(r.collectedPaise)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">
                        {formatINR(Math.max(0, r.billedPaise - r.collectedPaise))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="mt-3 h-72 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={computed.chartData} margin={{ top: 10, right: 12, left: -6, bottom: 0 }} barGap={4}>
                  <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#1e293b' : '#e2e8f0'} vertical={false} />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    domain={computed.maxChartValue === 0 ? [0, 1000] : [0, 'auto']}
                    tick={{ fontSize: 11, fill: isDark ? '#94a3b8' : '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={formatAxisINR}
                  />
                  <Tooltip
                    formatter={(val, name) => [
                      `₹${Number(val || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`,
                      name,
                    ]}
                    cursor={{ fill: isDark ? 'rgba(51,65,85,0.25)' : 'rgba(241,245,249,0.7)' }}
                    contentStyle={{
                      borderRadius: 10,
                      borderColor: isDark ? '#334155' : '#e2e8f0',
                      backgroundColor: isDark ? '#0f172a' : '#ffffff',
                      color: isDark ? '#f1f5f9' : '#0f172a',
                      fontSize: 12,
                    }}
                  />
                  <Bar dataKey="Billed" fill="#2563eb" radius={[6, 6, 0, 0]} maxBarSize={26} />
                  <Bar dataKey="Collected" fill="#10b981" radius={[6, 6, 0, 0]} maxBarSize={26} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="card flex flex-col p-5 lg:col-span-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Revenue by role</h3>
              <p className="text-xs text-slate-500">Per month, before GST</p>
            </div>
            {computed.allRoleSlices.length > 4 && (
              <button
                type="button"
                onClick={() => setExpandAllRoles((v) => !v)}
                className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
              >
                {expandAllRoles ? 'Group' : 'View all'}
              </button>
            )}
          </div>

          <div className="relative mx-auto mt-2 h-48 w-full max-w-[240px]">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={computed.donutSlices.length > 0 ? computed.donutSlices : [{ name: 'No active seats', value: 1, fill: '#cbd5e1' }]}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={58}
                  outerRadius={80}
                  paddingAngle={2}
                  stroke={isDark ? '#0f172a' : '#ffffff'}
                  strokeWidth={2}
                />
                <Tooltip
                  formatter={(val, _name, item) => [
                    `${formatINR(item?.payload?.amountPaise || 0)} (${item?.payload?.users || 0} user${item?.payload?.users === 1 ? '' : 's'})`,
                    item?.payload?.name || '',
                  ]}
                  contentStyle={{
                    borderRadius: 10,
                    borderColor: isDark ? '#334155' : '#e2e8f0',
                    backgroundColor: isDark ? '#0f172a' : '#ffffff',
                    color: isDark ? '#f1f5f9' : '#0f172a',
                    fontSize: 12,
                  }}
                />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <div className="tabular-nums text-xl font-extrabold text-slate-900">
                {formatINR(computed.mrrPaise)}
              </div>
              <div className="text-[11px] text-slate-500">per month</div>
            </div>
          </div>

          <div className="mt-auto space-y-2 pt-2 text-xs">
            {computed.compactRoleLegend.map((r) => (
              <div key={r.name} className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: r.fill }} />
                  <span className="truncate font-medium text-slate-800">{r.name}</span>
                  <span className="shrink-0 text-[11px] text-slate-500">
                    {r.users} user{r.users === 1 ? '' : 's'}
                  </span>
                </div>
                <span className="tabular-nums shrink-0 font-bold text-slate-900">
                  {formatINR(r.amountPaise)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 6. 3-Column Insights Row */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Needs attention */}
        <div className="card space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Needs attention</h3>
            <Link to="/compliance" className="text-[11px] font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
              GST &amp; Dunning
            </Link>
          </div>
          <div className="space-y-2">
            {[
              {
                label: 'Overdue invoices',
                count: computed.needsAttention.overdueCount,
                sub: formatINR(computed.needsAttention.overduePaise),
                warn: computed.needsAttention.overdueCount > 0,
              },
              {
                label: 'Due within 7 days',
                count: computed.needsAttention.dueIn7Count,
                sub: formatINR(computed.needsAttention.dueIn7Paise),
                warn: computed.needsAttention.dueIn7Count > 0,
              },
              {
                label: 'Renewals within 7 days',
                count: computed.needsAttention.renewalsCount,
                sub: computed.needsAttention.renewalsText,
                warn: computed.needsAttention.renewalsCount > 0,
              },
              {
                label: 'Billed for future periods',
                count: computed.needsAttention.futureCount,
                sub: formatINR(computed.needsAttention.futurePaise),
                warn: false,
              },
            ].map((item) => (
              <div
                key={item.label}
                className="flex items-center gap-3 rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60"
              >
                <span
                  className={`tabular-nums inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                    item.warn
                      ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300'
                      : 'bg-white text-slate-700 ring-1 ring-slate-200 dark:bg-slate-900 dark:text-slate-200 dark:ring-slate-700'
                  }`}
                >
                  {item.count}
                </span>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-slate-900">{item.label}</div>
                  <div className="truncate text-[11px] text-slate-500">{item.sub}</div>
                </div>
              </div>
            ))}
            {(computed.needsAttention.suspendedCount > 0 || computed.needsAttention.expiredCount > 0) && (
              <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-[11px] font-semibold text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                {computed.needsAttention.suspendedCount} suspended &bull; {computed.needsAttention.expiredCount} expired
              </div>
            )}
          </div>
        </div>

        {/* This month vs last month */}
        <div className="card space-y-4 p-5">
          <h3 className="text-sm font-bold text-slate-900">This month vs last month</h3>
          <div className="space-y-4">
            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">Billed</div>
              {[
                { label: 'This month', val: computed.mom.billedThisMonthPaise, max: computed.mom.billedMax, bold: true },
                { label: 'Last month', val: computed.mom.billedLastMonthPaise, max: computed.mom.billedMax, bold: false },
              ].map((row) => (
                <div key={row.label} className="flex items-center gap-3 text-xs">
                  <span className="w-20 shrink-0 text-slate-500">{row.label}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all"
                      style={{ width: `${row.val > 0 ? Math.max(4, Math.round((row.val / row.max) * 100)) : 0}%` }}
                    />
                  </div>
                  <span className={`tabular-nums w-20 text-right ${row.bold ? 'font-bold text-slate-900' : 'text-slate-500'}`}>
                    {formatINR(row.val)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-slate-700">Collected</div>
              {[
                { label: 'This month', val: computed.mom.collectedThisMonthPaise, max: computed.mom.collectedMax, bold: true },
                { label: 'Last month', val: computed.mom.collectedLastMonthPaise, max: computed.mom.collectedMax, bold: false },
              ].map((row) => (
                <div key={row.label} className="flex items-center gap-3 text-xs">
                  <span className="w-20 shrink-0 text-slate-500">{row.label}</span>
                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all"
                      style={{ width: `${row.val > 0 ? Math.max(4, Math.round((row.val / row.max) * 100)) : 0}%` }}
                    />
                  </div>
                  <span className={`tabular-nums w-20 text-right ${row.bold ? 'font-bold text-slate-900' : 'text-slate-500'}`}>
                    {formatINR(row.val)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Billing cycle savings */}
        <div className="card space-y-3 p-5">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Billing cycle savings</h3>
            <p className="text-xs text-slate-500">
              {computed.billableUsersCount} user{computed.billableUsersCount === 1 ? '' : 's'}, before GST, estimate
            </p>
          </div>
          <div className="divide-y divide-slate-100">
            {computed.cycleSavings.map((c) => (
              <div key={c.key} className="flex items-center justify-between py-2 text-xs">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-slate-800">{c.label}</span>
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    {c.discountPct}% off
                  </span>
                </div>
                <span className="tabular-nums font-bold text-slate-900">{formatINR(c.netPaise)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 7. Company comparison */}
      <div className="card overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">Company comparison</h3>
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-500">
              <tr>
                {[
                  ['name', 'Company', 'left'],
                  ['status', 'Status', 'left'],
                  ['activeUsers', 'Seats', 'right'],
                  ['mrrPaise', 'MRR', 'right'],
                  ['billedPaise', 'Billed', 'right'],
                  ['collectedPaise', 'Collected', 'right'],
                  ['outstandingPaise', 'Outstanding', 'right'],
                  ['paidThroughDate', 'Paid until', 'right'],
                ].map(([key, label, align]) => (
                  <th
                    key={key}
                    onClick={() => toggleSort(companySort, setCompanySort, key)}
                    className={`cursor-pointer select-none px-5 py-2.5 hover:text-slate-900 ${align === 'right' ? 'text-right' : ''}`}
                  >
                    {label}
                    <SortIcon active={companySort.key === key} dir={companySort.dir} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedCompanies.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-6 text-center text-slate-500">
                    No companies match the selected filters.
                  </td>
                </tr>
              ) : (
                sortedCompanies.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => {
                      setCompanyId((prev) => (prev === c.id ? '' : c.id));
                      setUserPage(1);
                    }}
                    className="cursor-pointer hover:bg-slate-50/70"
                    title="Click to filter dashboard by this company"
                  >
                    <td className="px-5 py-3 font-semibold text-slate-900">{c.name}</td>
                    <td className="px-5 py-3">
                      <Badge tone={invoiceBadgeTone(c.status)}>{c.status}</Badge>
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-slate-700">
                      {c.activeUsers} / {c.userLimit}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums font-medium text-slate-900">
                      {formatINR(c.mrrPaise)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-slate-700">
                      {formatINR(c.billedPaise)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatINR(c.collectedPaise)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums font-semibold text-slate-900">
                      {formatINR(c.outstandingPaise)}
                    </td>
                    <td className="px-5 py-3 text-right tabular-nums text-slate-700">
                      {toISODateUTC(c.paidThroughDate)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="divide-y divide-slate-100 md:hidden">
          {sortedCompanies.map((c) => (
            <div key={c.id} className="space-y-2 p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-sm text-slate-900">{c.name}</strong>
                <Badge tone={invoiceBadgeTone(c.status)}>{c.status}</Badge>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-slate-600">
                <span>Seats: <strong>{c.activeUsers}/{c.userLimit}</strong></span>
                <span className="text-right">MRR: <strong>{formatINR(c.mrrPaise)}</strong></span>
                <span>Billed: <strong>{formatINR(c.billedPaise)}</strong></span>
                <span className="text-right">Collected: <strong>{formatINR(c.collectedPaise)}</strong></span>
                <span>Outstanding: <strong>{formatINR(c.outstandingPaise)}</strong></span>
                <span className="text-right">Paid until: <strong>{toISODateUTC(c.paidThroughDate)}</strong></span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 8. Invoices Table */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">Invoices ({sortedInvoices.length})</h3>
          <Link to="/billing" className="text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
            Open Billing
          </Link>
        </div>
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-500">
              <tr>
                {[
                  ['invoiceNumber', 'Invoice', 'left'],
                  ['customerName', 'Company', 'left'],
                  ['periodStart', 'Period', 'left'],
                  ['dueDate', 'Due', 'left'],
                  ['totalPaise', 'Total', 'right'],
                  ['balancePaise', 'Balance', 'right'],
                  ['status', 'Status', 'left'],
                ].map(([key, label, align]) => (
                  <th
                    key={key}
                    onClick={() => toggleSort(invoiceSort, setInvoiceSort, key)}
                    className={`cursor-pointer select-none px-5 py-2.5 hover:text-slate-900 ${align === 'right' ? 'text-right' : ''}`}
                  >
                    {label}
                    <SortIcon active={invoiceSort.key === key} dir={invoiceSort.dir} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {sortedInvoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-6 text-center text-slate-500">
                    No invoices match your filters.
                  </td>
                </tr>
              ) : (
                sortedInvoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/70">
                    <td className="px-5 py-2.5 font-semibold text-slate-900">
                      <Link to="/billing" className="hover:text-indigo-600 hover:underline">
                        {inv.invoiceNumber}
                      </Link>
                    </td>
                    <td className="px-5 py-2.5 text-slate-700">{inv.customerName}</td>
                    <td className="px-5 py-2.5 tabular-nums text-slate-700">
                      {toISODateUTC(inv.periodStart)} to {toISODateUTC(inv.periodEnd)}
                    </td>
                    <td className="px-5 py-2.5 tabular-nums text-slate-700">{toISODateUTC(inv.dueDate)}</td>
                    <td className="px-5 py-2.5 text-right tabular-nums font-medium text-slate-900">
                      {formatINR(inv.totalPaise)}
                    </td>
                    <td className="px-5 py-2.5 text-right tabular-nums font-semibold text-slate-900">
                      {formatINR(inv.balancePaise)}
                    </td>
                    <td className="px-5 py-2.5">
                      <Badge tone={invoiceBadgeTone(inv.status)}>{inv.status}</Badge>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="divide-y divide-slate-100 md:hidden">
          {sortedInvoices.map((inv) => (
            <div key={inv.id} className="space-y-1.5 p-4 text-xs">
              <div className="flex items-center justify-between gap-2">
                <strong className="text-slate-900">{inv.invoiceNumber}</strong>
                <Badge tone={invoiceBadgeTone(inv.status)}>{inv.status}</Badge>
              </div>
              <div className="text-slate-600">{inv.customerName}</div>
              <div className="tabular-nums text-[11px] text-slate-500">
                {toISODateUTC(inv.periodStart)} to {toISODateUTC(inv.periodEnd)} &bull; Due {toISODateUTC(inv.dueDate)}
              </div>
              <div className="flex justify-between pt-1">
                <span className="tabular-nums font-medium text-slate-900">Total: {formatINR(inv.totalPaise)}</span>
                <span className="tabular-nums font-bold text-slate-900">Bal: {formatINR(inv.balancePaise)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* 9. User Billing Report */}
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <h3 className="text-sm font-bold text-slate-900">
            User billing report ({sortedUsers.length})
          </h3>
          <button type="button" onClick={handleExportCsv} className="btn-secondary px-3 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300">
            <Download className="h-3.5 w-3.5" />
            Download CSV
          </button>
        </div>

        <div className="hidden overflow-x-auto md:block">
          <table className="w-full min-w-[820px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 font-semibold text-slate-500">
              <tr>
                {[
                  ['fullName', 'User', 'left'],
                  ['companyName', 'Company', 'left'],
                  ['erpName', 'ERP', 'left'],
                  ['roleName', 'Role', 'left'],
                  ['status', 'Status', 'left'],
                  ['inactiveFrom', 'Inactive from', 'left'],
                  ['cycleChargePaise', 'Charge / cycle', 'right'],
                ].map(([key, label, align]) => (
                  <th
                    key={key}
                    onClick={() => toggleSort(userSort, setUserSort, key)}
                    className={`cursor-pointer select-none px-5 py-2.5 hover:text-slate-900 ${align === 'right' ? 'text-right' : ''}`}
                  >
                    {label}
                    <SortIcon active={userSort.key === key} dir={userSort.dir} />
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pagedUsers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-6 text-center text-slate-500">
                    No users match your filters.
                  </td>
                </tr>
              ) : (
                pagedUsers.map((u) => (
                  <tr key={u.userId} className="hover:bg-slate-50/70">
                    <td className="px-5 py-3">
                      <div className="font-semibold text-slate-900">{u.fullName}</div>
                      <div className="text-[11px] text-slate-500">{u.email || u.phone || '—'}</div>
                    </td>
                    <td className="px-5 py-3 text-slate-700">{u.companyName}</td>
                    <td className="px-5 py-3 text-slate-700">
                      {(u.erpRoles || []).map((r) => r.erpName).join(', ') || '—'}
                    </td>
                    <td className="px-5 py-3 text-slate-700">
                      {u.primaryRoleName || '—'}
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={invoiceBadgeTone(u.status)}>{u.status}</Badge>
                    </td>
                    <td className="px-5 py-3 tabular-nums text-slate-600">{u.inactiveFrom || '—'}</td>
                    <td className="px-5 py-3 text-right tabular-nums font-semibold text-slate-900">
                      {formatINR(u.cycleChargePaise)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-slate-100 md:hidden">
          {pagedUsers.map((u) => (
            <div key={u.userId} className="space-y-1.5 p-4 text-xs">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900">{u.fullName}</div>
                  <div className="truncate text-[11px] text-slate-500">{u.email || u.phone || '—'}</div>
                </div>
                <Badge tone={invoiceBadgeTone(u.status)}>{u.status}</Badge>
              </div>
              <div className="text-slate-600">
                {u.companyName} &bull; {(u.erpRoles || []).map((r) => r.erpName).join(', ')} &bull;{' '}
                <strong>{u.primaryRoleName}</strong>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="text-slate-500">{u.inactiveFrom ? `Inactive ${u.inactiveFrom}` : '—'}</span>
                <span className="tabular-nums font-bold text-slate-900">{formatINR(u.cycleChargePaise)}</span>
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-3 border-t border-slate-100 px-5 py-3 text-xs">
          <span className="tabular-nums text-slate-500">
            {userStart}–{userEnd} of {sortedUsers.length}
          </span>
          <button
            type="button"
            disabled={safeUserPage <= 1}
            onClick={() => setUserPage((p) => Math.max(1, p - 1))}
            className="btn-secondary px-3 py-1 text-xs"
          >
            Prev
          </button>
          <button
            type="button"
            disabled={safeUserPage >= totalUserPages}
            onClick={() => setUserPage((p) => Math.min(totalUserPages, p + 1))}
            className="btn-secondary px-3 py-1 text-xs"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
