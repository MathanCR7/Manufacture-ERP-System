/**
 * Pure date-range filter helpers for `/sales/list`, mirroring the Purchase Orders
 * time-period popover behaviour with timezone-safe YYYY-MM-DD comparisons.
 */

export const SALES_DATE_BASIS_OPTIONS = [
  {
    key: 'order_date',
    label: 'Order / Inv Date',
    shortLabel: 'Inv',
    calcLabel: 'Order / Invoice Date',
    title: 'Filter sales transactions by Order / Invoice Date',
  },
  {
    key: 'delivery_date',
    label: 'Delivery Date',
    shortLabel: 'Delv',
    calcLabel: 'Delivery Date',
    title: 'Filter sales transactions by Delivery Date',
  },
];

export function calculateDateRangeBounds(
  period = 'all',
  appliedCustomStart = '',
  appliedCustomEnd = '',
  nowInput = new Date()
) {
  const now = new Date(nowInput);
  let start = null;
  let end = null;

  if (period === 'today') {
    start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  } else if (period === 'this_year') {
    start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
    end = new Date(now.getFullYear(), 11, 31, 23, 59, 59, 999);
  } else if (period === 'this_week') {
    const dayOfWeek = (now.getDay() + 6) % 7;
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek, 0, 0, 0, 0);
    start = monday;
    end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  } else if (period === 'last_week') {
    const dayOfWeek = (now.getDay() + 6) % 7;
    const lastMonday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - dayOfWeek - 7, 0, 0, 0, 0);
    const lastSunday = new Date(lastMonday.getFullYear(), lastMonday.getMonth(), lastMonday.getDate() + 6, 23, 59, 59, 999);
    start = lastMonday;
    end = lastSunday;
  } else if (period === 'this_month') {
    start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
    end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
  } else if (period === 'last_month') {
    start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
  } else if (period === 'custom' || appliedCustomStart || appliedCustomEnd) {
    if (appliedCustomStart) {
      const p = String(appliedCustomStart).split('-');
      if (p.length === 3) {
        start = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 0, 0, 0, 0);
      }
    }
    if (appliedCustomEnd) {
      const p = String(appliedCustomEnd).split('-');
      if (p.length === 3) {
        end = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 23, 59, 59, 999);
      }
    }
  }

  return { start, end };
}

export function isDateWithinBounds(rawDate, period = 'all', bounds = { start: null, end: null }) {
  if (period === 'all') return true;
  if (!bounds?.start && !bounds?.end) return true;
  if (!rawDate) return false;

  let targetTime;
  if (typeof rawDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rawDate.trim())) {
    const parts = rawDate.trim().split('-');
    targetTime = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0).getTime();
  } else {
    const parsed = new Date(rawDate);
    if (Number.isNaN(parsed.getTime())) return false;
    targetTime = parsed.getTime();
  }

  if (bounds.start && targetTime < bounds.start.getTime()) return false;
  if (bounds.end && targetTime > bounds.end.getTime()) return false;
  return true;
}

export function getSalesOrderFilterDate(order, dateBasis = 'order_date') {
  if (!order) return null;
  if (dateBasis === 'delivery_date') {
    return order.deliveryDate || order.documentDate || order.postingDate || order.createdAt || null;
  }
  return order.createdAt || order.postingDate || order.documentDate || null;
}

export function formatSalesPeriodDisplay(
  period = 'all',
  bounds = { start: null, end: null },
  dateBasis = 'order_date',
  nowInput = new Date()
) {
  const formatDate = (d) => {
    if (!d) return '';
    return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  };
  const targetDateLabel = dateBasis === 'delivery_date' ? 'Delivery Date' : 'Order / Invoice Date';
  const now = new Date(nowInput);

  if (period === 'all') {
    return {
      label: 'All Time',
      shortBadge: 'All Time',
      rangeText: `Lifetime transactions up to ${formatDate(now)}`,
      dateBasisLabel: targetDateLabel,
      isHistorical: false,
    };
  }
  if (period === 'today') {
    return {
      label: 'Today',
      shortBadge: 'Today',
      rangeText: `${formatDate(now)} (00:00 - 23:59)`,
      dateBasisLabel: targetDateLabel,
      isHistorical: false,
    };
  }
  if (period === 'this_year') {
    return {
      label: 'This Year',
      shortBadge: 'This Year',
      rangeText: `${formatDate(bounds.start)} to ${formatDate(bounds.end)} (${now.getFullYear()})`,
      dateBasisLabel: targetDateLabel,
      isHistorical: false,
    };
  }
  if (period === 'this_week') {
    return {
      label: 'This Week',
      shortBadge: 'This Week',
      rangeText: `${formatDate(bounds.start)} to ${formatDate(bounds.end)} (Mon to Today)`,
      dateBasisLabel: targetDateLabel,
      isHistorical: false,
    };
  }
  if (period === 'last_week') {
    return {
      label: 'Last Week',
      shortBadge: 'Last Week',
      rangeText: `${formatDate(bounds.start)} to ${formatDate(bounds.end)} (Last Week Mon–Sun)`,
      dateBasisLabel: targetDateLabel,
      isHistorical: true,
    };
  }
  if (period === 'this_month') {
    return {
      label: 'This Month',
      shortBadge: 'This Month',
      rangeText: `${formatDate(bounds.start)} to ${formatDate(bounds.end)}`,
      dateBasisLabel: targetDateLabel,
      isHistorical: false,
    };
  }
  if (period === 'last_month') {
    return {
      label: 'Last Month',
      shortBadge: 'Last Month',
      rangeText: `${formatDate(bounds.start)} to ${formatDate(bounds.end)} (Previous Month)`,
      dateBasisLabel: targetDateLabel,
      isHistorical: true,
    };
  }
  if (period === 'custom') {
    return {
      label: 'Custom Range',
      shortBadge: 'Custom Range',
      rangeText: `${formatDate(bounds.start) || 'Start'} to ${formatDate(bounds.end) || 'End'}`,
      dateBasisLabel: targetDateLabel,
      isHistorical: Boolean(bounds.end && bounds.end.getTime() < now.getTime()),
    };
  }
  return {
    label: 'All Time',
    shortBadge: 'All Time',
    rangeText: 'All Sales Transactions',
    dateBasisLabel: targetDateLabel,
    isHistorical: false,
  };
}
