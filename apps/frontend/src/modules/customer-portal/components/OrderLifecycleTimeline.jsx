import {
  ShoppingBag,
  CheckCircle2,
  Factory,
  Package,
  Truck,
  ShieldCheck
} from 'lucide-react';
import { getOrderStageRank } from '../constants/portalConstants';

function findEventTimestamp(events, keywords) {
  if (!Array.isArray(events) || events.length === 0) return null;
  for (let i = 0; i < events.length; i += 1) {
    const ev = events[i];
    const lbl = String(ev?.label || '').toLowerCase();
    if (ev?.at && keywords.some((kw) => lbl.includes(kw))) {
      return ev.at;
    }
  }
  return null;
}

function getStageTimestamps(order, stageRank) {
  const events = Array.isArray(order?.statusHistory) ? order.statusHistory : [];
  const placedAt = order?.createdAt || findEventTimestamp(events, ['order placed']) || null;
  const receivedAt =
    order?.orderReceivedAt ||
    order?.salesOrderRaisedAt ||
    findEventTimestamp(events, ['order received', 'order confirmed']) ||
    null;

  const isProdOrWait =
    order?.status === 'ON_PRODUCTION' || order?.status === 'WAITING_FOR_DISPATCH';
  const stage3At =
    findEventTimestamp(events, ['production', 'waiting for dispatch']) ||
    (isProdOrWait ? order?.updatedAt || order?.salesOrderRaisedAt : null) ||
    (stageRank >= 3 ? order?.salesOrderRaisedAt || order?.orderReceivedAt : null) ||
    null;

  const outForDeliveryAt =
    order?.outForDeliveryAt ||
    findEventTimestamp(events, ['out for delivery', 'dispatched', 'delivery note']) ||
    null;

  const deliveredAt =
    order?.deliveredAt ||
    findEventTimestamp(events, ['delivered']) ||
    (stageRank === 5 ? order?.invoicedAt : null) ||
    null;

  return {
    1: placedAt,
    2: stageRank >= 2 ? receivedAt : null,
    3: stageRank >= 3 ? stage3At : null,
    4: stageRank >= 4 ? outForDeliveryAt : null,
    5: stageRank >= 5 ? deliveredAt : null
  };
}

function formatStepDateTime(value) {
  if (!value) return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return {
    date: d.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric'
    }),
    time: d.toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      second: '2-digit',
      hour12: true
    })
  };
}

/**
 * Reusable 5-stage order progress timeline with circular icons and per-stage date & time.
 * Variants:
 * - "full" / "bar": 5 connected icon nodes + stage label + respective date & time underneath each icon
 * - "compact": slim progress bar + icons + date/time for Dashboard summary
 */
export default function OrderLifecycleTimeline({ order, variant = 'full' }) {
  if (!order) return null;
  const s = order.status;
  if (s === 'QUOTATION_REJECTED' || s === 'CANCELLED') return null;

  const isOnProd = s === 'ON_PRODUCTION';
  const stageRank = getOrderStageRank(s);
  const timestamps = getStageTimestamps(order, stageRank);

  const steps = [
    { rank: 1, label: 'Order Placed', icon: ShoppingBag },
    { rank: 2, label: 'Order Received', icon: CheckCircle2 },
    {
      rank: 3,
      label: isOnProd ? 'On Production' : 'Waiting Dispatch',
      icon: isOnProd ? Factory : Package,
      isProd: isOnProd
    },
    { rank: 4, label: 'Out for Delivery', icon: Truck },
    { rank: 5, label: 'Delivered', icon: ShieldCheck }
  ];

  if (variant === 'compact') {
    const pct = Math.min(100, Math.round((stageRank / 5) * 100));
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
            const Icon = step.icon;
            const active = stageRank >= step.rank;
            const dt = active ? formatStepDateTime(timestamps[step.rank]) : null;
            return (
              <div key={step.rank} className="flex flex-col items-center gap-0.5 min-w-0">
                <Icon
                  className={`w-3.5 h-3.5 ${
                    active
                      ? 'text-[#2F588C] dark:text-sky-300'
                      : 'text-slate-300 dark:text-slate-600'
                  }`}
                />
                <span
                  className={`text-[9.5px] sm:text-[10.5px] leading-tight truncate max-w-full ${
                    active
                      ? 'font-bold text-[#2F588C] dark:text-sky-300'
                      : 'font-medium text-slate-400 dark:text-slate-500'
                  }`}
                  title={step.label}
                >
                  {step.label}
                </span>
                {dt && (
                  <span className="text-[8.5px] font-mono text-slate-500 dark:text-slate-400 leading-tight truncate max-w-full">
                    {dt.date}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="pt-2 pb-1 overflow-x-auto">
      <div className="flex items-start justify-between min-w-[480px] gap-1 relative">
        {steps.map((step, idx) => {
          const Icon = step.icon;
          const completed = stageRank > step.rank || (stageRank === 5 && step.rank === 5);
          const current = stageRank === step.rank && stageRank !== 5;
          const reached = completed || current;
          const dt = reached ? formatStepDateTime(timestamps[step.rank]) : null;

          const circleCls = completed
            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
            : current
              ? step.isProd
                ? 'bg-orange-500 text-white border-orange-500 ring-4 ring-orange-100 dark:ring-orange-950/80 shadow-xs'
                : 'bg-[#2F588C] text-white border-[#2F588C] ring-4 ring-sky-100 dark:ring-sky-950/80 shadow-xs'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700';

          const lineCls =
            stageRank > step.rank
              ? 'bg-emerald-500'
              : stageRank === step.rank
                ? step.isProd
                  ? 'bg-gradient-to-r from-orange-400 to-slate-200 dark:to-slate-800'
                  : 'bg-gradient-to-r from-[#2F588C] to-slate-200 dark:to-slate-800'
                : 'bg-slate-200 dark:bg-slate-800';

          return (
            <div key={step.rank} className="flex-1 flex flex-col items-center relative px-1">
              {idx < steps.length - 1 && (
                <div className={`h-0.5 w-full absolute top-4 left-1/2 -z-0 ${lineCls}`} />
              )}
              <div
                className={`w-8 h-8 rounded-full border flex items-center justify-center z-10 transition-all ${circleCls}`}
                title={step.label}
              >
                <Icon className="w-4 h-4" />
              </div>
              <span
                className={`text-[10.5px] font-bold mt-1.5 text-center leading-tight ${
                  reached
                    ? current && step.isProd
                      ? 'text-orange-600 dark:text-orange-400'
                      : 'text-[#0F1E33] dark:text-white'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {step.label}
              </span>
              {dt ? (
                <div className="mt-0.5 text-center leading-tight font-mono">
                  <div className="text-[9.5px] font-semibold text-slate-600 dark:text-slate-300">
                    {dt.date}
                  </div>
                  <div className="text-[9px] text-slate-500 dark:text-slate-400">
                    {dt.time}
                  </div>
                </div>
              ) : (
                <div className="mt-0.5 text-[9px] font-medium text-slate-300 dark:text-slate-600">
                  {reached ? 'Updated' : 'Pending'}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
