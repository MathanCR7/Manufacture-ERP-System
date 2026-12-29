import { useMemo } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell
} from 'recharts';
import { Plus, ShoppingCart } from 'lucide-react';

const fmtINR = (v) =>
  `₹${Number(v || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;

const fmtShortINR = (v) => {
  const n = Number(v || 0);
  if (n >= 100000) return `₹${(n / 100000).toFixed(1).replace(/\.0$/, '')}L`;
  if (n >= 1000) return `₹${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `₹${Math.round(n)}`;
};

const fmtCompactINR = (v) => {
  const n = Number(v || 0);
  return Number.isInteger(n)
    ? `₹${n.toLocaleString('en-IN')}`
    : `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
};

const STATUS_PILL_MAP = {
  ORDER_PLACED: { label: 'Order placed', cls: 'bg-amber-100/90 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300' },
  REQUESTED: { label: 'Order placed', cls: 'bg-amber-100/90 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300' },
  QUOTATION_SENT: { label: 'Quote received', cls: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300' },
  QUOTATION_ACCEPTED: { label: 'Quote accepted', cls: 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300' },
  QUOTATION_REJECTED: { label: 'Declined', cls: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300' },
  ORDER_RECEIVED: { label: 'Order received', cls: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300' },
  WAITING_FOR_DISPATCH: { label: 'Waiting dispatch', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300' },
  ON_PRODUCTION: { label: 'On production', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300' },
  SALES_ORDER_RAISED: { label: 'Order received', cls: 'bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300' },
  OUT_FOR_DELIVERY: { label: 'Out for delivery', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300' },
  DISPATCHED: { label: 'Out for delivery', cls: 'bg-sky-100 text-sky-800 dark:bg-sky-950/70 dark:text-sky-300' },
  DELIVERED: { label: 'Delivered', cls: 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-300' },
  INVOICED: { label: 'Delivered', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300' },
  CANCELLED: { label: 'Cancelled', cls: 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400' }
};

function getOrderStageRank(status) {
  if (['DELIVERED', 'INVOICED'].includes(status)) return 5;
  if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(status)) return 4;
  if (['WAITING_FOR_DISPATCH', 'ON_PRODUCTION'].includes(status)) return 3;
  if (['ORDER_RECEIVED', 'SALES_ORDER_RAISED'].includes(status)) return 2;
  return 1;
}

function DashboardProgressTrack({ order }) {
  if (!order) return null;
  const rank = getOrderStageRank(order.status);
  const isProd = order.status === 'ON_PRODUCTION';
  const pct = Math.min(100, Math.round((rank / 5) * 100));
  const steps = [
    { rank: 1, label: 'Order placed' },
    { rank: 2, label: 'Order received' },
    { rank: 3, label: isProd ? 'On production' : 'Waiting dispatch' },
    { rank: 4, label: 'Out for delivery' },
    { rank: 5, label: 'Delivered' }
  ];

  return (
    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
      <div className="text-[11.5px] font-bold text-slate-900 dark:text-white">
        {order.orderNumber} progress
      </div>
      <div className="w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
        <div
          className="h-full rounded-full bg-[#35639B] dark:bg-sky-400 transition-all duration-500"
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="grid grid-cols-5 gap-1 text-center">
        {steps.map((step) => {
          const active = rank >= step.rank;
          return (
            <span
              key={step.rank}
              className={`text-[9.5px] sm:text-[10.5px] leading-tight truncate ${
                active
                  ? 'font-bold text-[#2F588C] dark:text-sky-300'
                  : 'font-medium text-slate-400 dark:text-slate-500'
              }`}
              title={step.label}
            >
              {step.label}
            </span>
          );
        })}
      </div>
    </div>
  );
}

export default function CustomerPortalDashboard({
  myOrders = [],
  products = [],
  categories = [],
  cartTotals = { count: 0, estimatedTotal: 0 },
  notifications = [],
  isDark = false,
  onNavigateView,
  onSelectOrder,
  onSelectCategory
}) {
  const onProductionOrders = useMemo(
    () => myOrders.filter((o) => o.status === 'ON_PRODUCTION'),
    [myOrders]
  );

  const onProductionTotal = useMemo(
    () => onProductionOrders.reduce((sum, o) => sum + Number(o.grandTotal || 0), 0),
    [onProductionOrders]
  );

  const latestOrder = myOrders[0] || null;
  const featuredOrder = useMemo(
    () =>
      myOrders.find((o) => o.status === 'ON_PRODUCTION') ||
      myOrders.find((o) => o.status === 'OUT_FOR_DELIVERY' || o.status === 'WAITING_FOR_DISPATCH') ||
      myOrders[0] ||
      null,
    [myOrders]
  );

  // Live 6-month purchase series computed strictly from THIS customer's orders
  const monthlyPurchases = useMemo(() => {
    const now = new Date();
    const buckets = [];
    for (let i = 5; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      buckets.push({
        key,
        month: d.toLocaleDateString('en-IN', { month: 'short' }),
        total: 0,
        orders: 0
      });
    }
    const map = new Map(buckets.map((b) => [b.key, b]));
    myOrders.forEach((o) => {
      if (o.status === 'CANCELLED' || o.status === 'QUOTATION_REJECTED') return;
      const dt = new Date(o.createdAt);
      if (Number.isNaN(dt.getTime())) return;
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`;
      const bucket = map.get(key);
      if (bucket) {
        bucket.total = Number((bucket.total + Number(o.grandTotal || 0)).toFixed(2));
        bucket.orders += 1;
      }
    });
    return buckets;
  }, [myOrders]);

  // Live Order Status Donut breakdown computed strictly from THIS customer's orders
  const statusData = useMemo(() => {
    const counts = {
      delivered: 0,
      onProduction: 0,
      orderPlaced: 0,
      waitingDispatch: 0,
      outForDelivery: 0
    };
    myOrders.forEach((o) => {
      const s = o.status;
      if (['DELIVERED', 'INVOICED'].includes(s)) counts.delivered += 1;
      else if (s === 'ON_PRODUCTION') counts.onProduction += 1;
      else if (['OUT_FOR_DELIVERY', 'DISPATCHED'].includes(s)) counts.outForDelivery += 1;
      else if (['WAITING_FOR_DISPATCH', 'ORDER_RECEIVED', 'SALES_ORDER_RAISED'].includes(s)) counts.waitingDispatch += 1;
      else if (['ORDER_PLACED', 'REQUESTED', 'QUOTATION_SENT', 'QUOTATION_ACCEPTED'].includes(s)) counts.orderPlaced += 1;
    });
    return [
      { name: 'Delivered', value: counts.delivered, color: '#5886BE' },
      { name: 'On production', value: counts.onProduction, color: '#D16C7B' },
      { name: 'Order placed', value: counts.orderPlaced, color: '#A595CE' },
      { name: 'Waiting dispatch', value: counts.waitingDispatch, color: '#6FB8D9' },
      { name: 'Out for delivery', value: counts.outForDelivery, color: '#39A78E' }
    ].filter((d) => d.value > 0);
  }, [myOrders]);

  // Live Products by Category horizontal pill bars
  const categoryBars = useMemo(() => {
    const countMap = new Map();
    products.forEach((p) => {
      countMap.set(p.categoryId, (countMap.get(p.categoryId) || 0) + 1);
    });
    const rows = categories.map((c) => ({
      id: c.id,
      name: c.name,
      count: countMap.get(c.id) || 0
    }));
    rows.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    const maxCount = Math.max(1, ...rows.map((r) => r.count));
    return rows.map((r) => ({ ...r, pct: Math.round((r.count / maxCount) * 100) }));
  }, [categories, products]);

  const recentOrders = useMemo(() => myOrders.slice(0, 5), [myOrders]);

  const kpiCards = [
    {
      id: 'my-orders',
      title: 'My orders',
      value: String(myOrders.length),
      sub: 'All orders & invoices',
      bg: 'bg-[#466EA5] dark:bg-[#2F4E7C]',
      onClick: () => onNavigateView('orders')
    },
    {
      id: 'on-production',
      title: 'On production',
      value: fmtCompactINR(onProductionTotal),
      sub:
        onProductionOrders.length > 0
          ? `${onProductionOrders[0].orderNumber}${onProductionOrders.length > 1 ? ` +${onProductionOrders.length - 1} more` : ''}, ${String(onProductionOrders[0].paymentStatus || 'unpaid').toLowerCase()}`
          : 'No orders in production',
      bg: 'bg-[#C95C6E] dark:bg-[#8E3A49]',
      onClick: () => onNavigateView('track')
    },
    {
      id: 'latest-order',
      title: 'Latest order',
      value: fmtCompactINR(latestOrder?.grandTotal || 0),
      sub: latestOrder
        ? `${latestOrder.orderNumber}, ${String(latestOrder.paymentStatus || 'unpaid').toLowerCase()}`
        : 'No orders placed yet',
      bg: 'bg-[#8A7DB6] dark:bg-[#5B4F85]',
      onClick: () => (latestOrder ? onSelectOrder(latestOrder) : onNavigateView('orders'))
    },
    {
      id: 'in-cart',
      title: 'In cart',
      value: fmtCompactINR(cartTotals.estimatedTotal || 0),
      sub: `${cartTotals.count} units, not yet ordered`,
      bg: 'bg-[#B1738A] dark:bg-[#734457]',
      onClick: () => onNavigateView('add_order')
    }
  ];

  const axisColor = isDark ? '#94A3B8' : '#64748B';
  const gridColor = isDark ? '#1E293B' : '#E8EEF5';

  return (
    <div className="space-y-4">
      {/* 4 COLORED KPI CARDS */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
        {kpiCards.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={card.onClick}
            className={`${card.bg} text-white rounded-2xl px-4 py-3.5 text-left shadow-sm hover:shadow-md hover:-translate-y-0.5 transition-all cursor-pointer`}
          >
            <div className="text-[11px] font-medium text-white/85">{card.title}</div>
            <div className="text-[22px] font-extrabold font-mono tracking-tight leading-tight mt-1">
              {card.value}
            </div>
            <div className="text-[10.5px] text-white/80 mt-1 truncate">{card.sub}</div>
          </button>
        ))}
      </div>

      {/* 2-COLUMN CHARTS ROW: MONTHLY PURCHASES + ORDER STATUS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-2xs">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h3 className="text-[13.5px] font-extrabold text-slate-900 dark:text-white">
              Monthly purchases
            </h3>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
              Last 6 months • Live
            </span>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={monthlyPurchases} margin={{ top: 18, right: 16, left: -8, bottom: 2 }}>
                <defs>
                  <linearGradient id="cpPurchaseGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#5D8ED0" stopOpacity={0.35} />
                    <stop offset="95%" stopColor="#5D8ED0" stopOpacity={0.04} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis
                  dataKey="month"
                  tick={{ fill: axisColor, fontSize: 11 }}
                  axisLine={{ stroke: gridColor }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: axisColor, fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                  tickFormatter={(v) => (v > 0 ? fmtShortINR(v) : '₹0')}
                />
                <Tooltip
                  formatter={(value) => [fmtINR(value), 'Purchases']}
                  contentStyle={{
                    borderRadius: '12px',
                    borderColor: isDark ? '#334155' : '#E2E8F0',
                    backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                    fontSize: '11.5px'
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="total"
                  stroke="#4C7DBE"
                  strokeWidth={2.5}
                  fill="url(#cpPurchaseGrad)"
                  dot={{ r: 4, fill: '#4C7DBE', strokeWidth: 2, stroke: isDark ? '#0F172A' : '#FFFFFF' }}
                  activeDot={{ r: 6, fill: '#325A8B' }}
                  label={({ x, y, value }) =>
                    value > 0 ? (
                      <text
                        x={x}
                        y={y - 10}
                        textAnchor="middle"
                        fill={isDark ? '#CBD5E1' : '#334155'}
                        fontSize={10}
                        fontWeight={600}
                      >
                        {fmtShortINR(value)}
                      </text>
                    ) : null
                  }
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-2xs flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h3 className="text-[13.5px] font-extrabold text-slate-900 dark:text-white">
              Order status
            </h3>
            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
              Live
            </span>
          </div>

          {statusData.length === 0 ? (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-400 py-8">
              No orders yet
            </div>
          ) : (
            <div className="flex-1 flex flex-col sm:flex-row lg:flex-col xl:flex-row items-center justify-center gap-4">
              <div className="w-[156px] h-[156px] shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={statusData}
                      dataKey="value"
                      nameKey="name"
                      cx="50%"
                      cy="50%"
                      innerRadius={44}
                      outerRadius={68}
                      paddingAngle={2}
                      stroke="none"
                    >
                      {statusData.map((entry) => (
                        <Cell key={entry.name} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        borderRadius: '10px',
                        borderColor: isDark ? '#334155' : '#E2E8F0',
                        backgroundColor: isDark ? '#0F172A' : '#FFFFFF',
                        fontSize: '11px'
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="space-y-2 text-[11.5px] min-w-[130px]">
                {statusData.map((item) => (
                  <div key={item.name} className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="truncate">{item.name}:</span>
                    <strong className="font-mono text-slate-900 dark:text-white ml-auto">{item.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 2-COLUMN ROW: RECENT ORDERS + PROGRESS | NOTIFICATIONS */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-2xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-[13.5px] font-extrabold text-slate-900 dark:text-white">
              Recent orders
            </h3>
            <button
              type="button"
              onClick={() => onNavigateView('orders')}
              className="text-[11px] font-bold text-[#325A8B] dark:text-sky-400 hover:underline cursor-pointer"
            >
              View all ({myOrders.length})
            </button>
          </div>

          {recentOrders.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              No orders yet. Click &ldquo;+ Add Order&rdquo; to place your first B2B order.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-[12px] border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[10.5px] text-slate-400 dark:text-slate-500">
                    <th className="py-2 text-left font-semibold">Order</th>
                    <th className="py-2 text-left font-semibold">Date</th>
                    <th className="py-2 text-left font-semibold">Status</th>
                    <th className="py-2 text-right font-semibold">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {recentOrders.map((ord) => {
                    const pill = STATUS_PILL_MAP[ord.status] || {
                      label: ord.status,
                      cls: 'bg-slate-100 text-slate-700'
                    };
                    return (
                      <tr
                        key={ord.id}
                        onClick={() => onSelectOrder(ord)}
                        className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 cursor-pointer transition-colors"
                      >
                        <td className="py-2.5 pr-2 font-mono font-bold text-slate-900 dark:text-white whitespace-nowrap">
                          {ord.orderNumber}
                        </td>
                        <td className="py-2.5 pr-2 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {new Date(ord.createdAt).toLocaleDateString('en-IN', {
                            day: '2-digit',
                            month: 'short'
                          })}
                        </td>
                        <td className="py-2.5 pr-2 whitespace-nowrap">
                          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${pill.cls}`}>
                            {pill.label}
                          </span>
                        </td>
                        <td className="py-2.5 text-right font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {fmtINR(ord.grandTotal)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <DashboardProgressTrack order={featuredOrder} />
        </div>

        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-2xs flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h3 className="text-[13.5px] font-extrabold text-slate-900 dark:text-white">
              Notifications
            </h3>
            {notifications.length === 0 ? (
              <p className="text-xs text-slate-400">You are all caught up.</p>
            ) : (
              <div className="space-y-2.5">
                {notifications.slice(0, 5).map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => (n.order ? onSelectOrder(n.order) : onNavigateView('orders'))}
                    className="w-full text-left flex items-start gap-2.5 text-[11.5px] text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <span
                      className={`w-2.5 h-2.5 rounded-full mt-1 shrink-0 ${
                        n.tone === 'rose'
                          ? 'bg-[#D15B6C]'
                          : n.tone === 'emerald'
                          ? 'bg-emerald-500'
                          : 'bg-[#35639B]'
                      }`}
                    />
                    <span className="leading-snug">{n.text}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onNavigateView('add_order')}
              className="h-9 px-4 rounded-xl bg-[#325A8B] hover:bg-[#274870] text-white text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer shadow-xs transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Order</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateView('add_order')}
              className="h-9 px-4 rounded-xl border border-[#325A8B]/40 dark:border-sky-700 text-[#2C5282] dark:text-sky-300 hover:bg-sky-50 dark:hover:bg-sky-950/40 text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>View cart ({cartTotals.count})</span>
            </button>
          </div>
        </div>
      </div>

      {/* FULL-WIDTH PRODUCTS BY CATEGORY HORIZONTAL BAR CHART */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-2xl p-4 shadow-2xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[13.5px] font-extrabold text-slate-900 dark:text-white">
            Products by category ({products.length})
          </h3>
          <button
            type="button"
            onClick={() => onNavigateView('catalog')}
            className="text-[11px] font-bold text-[#325A8B] dark:text-sky-400 hover:underline cursor-pointer"
          >
            Browse catalog
          </button>
        </div>

        <div className="space-y-2">
          {categoryBars.map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelectCategory(cat.id)}
              className="w-full flex items-center gap-3 text-left group cursor-pointer"
              title={`Filter Products by ${cat.name}`}
            >
              <span className="w-[100px] sm:w-[118px] text-[11.5px] font-medium text-slate-600 dark:text-slate-300 group-hover:text-[#325A8B] dark:group-hover:text-sky-300 truncate shrink-0">
                {cat.name}
              </span>
              <div className="flex-1 flex items-center gap-2 min-w-0">
                {cat.count > 0 ? (
                  <div
                    className="h-3.5 rounded-full bg-[#6897D2] group-hover:bg-[#3B6EA8] dark:bg-[#4A7BB8] dark:group-hover:bg-sky-400 transition-all"
                    style={{ width: `${Math.max(3, cat.pct)}%` }}
                  />
                ) : (
                  <div className="h-3.5 w-1 rounded-full bg-slate-200 dark:bg-slate-700" />
                )}
                <span className="text-[11.5px] font-bold font-mono text-slate-800 dark:text-slate-200 shrink-0">
                  {cat.count}
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
