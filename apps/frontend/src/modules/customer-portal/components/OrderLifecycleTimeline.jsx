import {
  ShoppingBag,
  CheckCircle2,
  Factory,
  Package,
  CalendarClock,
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

  const courierScheduledAt =
    order?.shipmentTracking?.dispatchDate ||
    order?.shipmentTracking?.updatedAt ||
    findEventTimestamp(events, ['courier assigned', 'scheduled for delivery']) ||
    null;

  const outForDeliveryAt =
    order?.outForDeliveryAt ||
    findEventTimestamp(events, ['out for delivery', 'dispatched', 'delivery note']) ||
    null;

  const deliveredAt =
    order?.deliveredAt ||
    findEventTimestamp(events, ['delivered']) ||
    (stageRank === 6 ? order?.invoicedAt : null) ||
    null;

  return {
    1: placedAt,
    2: stageRank >= 2 ? receivedAt : null,
    3: stageRank >= 3 ? stage3At : null,
    4: stageRank >= 4 ? courierScheduledAt : null,
    5: stageRank >= 5 ? outForDeliveryAt : null,
    6: stageRank >= 6 ? deliveredAt : null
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

function formatExpectedDateOnly(value) {
  if (!value) return null;
  const s = String(value).trim();
  const dmy = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = dmy ? new Date(`${dmy[1]}-${dmy[2]}-${dmy[3]}T00:00:00Z`) : new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

/**
 * Reusable 6-stage order progress timeline with circular icons and per-stage date & time:
 *   1. Order Placed
 *   2. Order Received
 *   3. Waiting Dispatch / On Production
 *   4. Courier Assigned (intermediate stage when courier details are set before expected delivery date)
 *   5. Out for Delivery (auto-activates when expected delivery date arrives)
 *   6. Delivered
 */
export default function OrderLifecycleTimeline({ order, variant = 'full' }) {
  if (!order) return null;
  const s = order.status;
  if (s === 'QUOTATION_REJECTED' || s === 'CANCELLED') return null;

  const isOnProd = s === 'ON_PRODUCTION';
  const stageRank = getOrderStageRank(s);
  const timestamps = getStageTimestamps(order, stageRank);
  const expDeliveryStr = formatExpectedDateOnly(
    order?.shipmentTracking?.expectedDeliveryDate || order?.expectedDeliveryDate
  );

  const steps = [
    { rank: 1, label: 'Order Placed', icon: ShoppingBag },
    { rank: 2, label: 'Order Received', icon: CheckCircle2 },
    {
      rank: 3,
      label: isOnProd ? 'On Production' : 'Waiting Dispatch',
      icon: isOnProd ? Factory : Package,
      isProd: isOnProd
    },
    {
      rank: 4,
      label: 'Courier Assigned',
      icon: CalendarClock,
      subNote: expDeliveryStr && stageRank === 4 ? `ETA ${expDeliveryStr}` : null
    },
    { rank: 5, label: 'Out for Delivery', icon: Truck },
    { rank: 6, label: 'Delivered', icon: ShieldCheck }
  ];

  if (variant === 'compact') {
    const pct = Math.min(100, Math.round((stageRank / 6) * 100));
    return (
      <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
        <div className="text-[10.5px] font-bold text-slate-900 dark:text-white">
          {order.orderNumber} progress
        </div>
        <div className="w-full h-1 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full rounded-full bg-[#35639B] dark:bg-sky-400 transition-all duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>
        <div className="grid grid-cols-6 gap-1 text-center">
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
                  className={`text-[9px] sm:text-[10px] leading-tight truncate max-w-full ${
                    active
                      ? 'font-bold text-[#2F588C] dark:text-sky-300'
                      : 'font-medium text-slate-400 dark:text-slate-500'
                  }`}
                  title={step.label}
                >
                  {step.label}
                </span>
                {step.subNote ? (
                  <span className="text-[8px] font-mono text-cyan-600 dark:text-cyan-400 leading-tight truncate max-w-full">
                    {step.subNote}
                  </span>
                ) : dt ? (
                  <span className="text-[8px] font-mono text-slate-500 dark:text-slate-400 leading-tight truncate max-w-full">
                    {dt.date}
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="pt-2 pb-1 overflow-x-auto">
      <div className="flex items-start justify-between min-w-[540px] gap-1 relative">
        {steps.map((step, idx) => {
          const Icon = step.icon;
          const completed = stageRank > step.rank || (stageRank === 6 && step.rank === 6);
          const current = stageRank === step.rank && stageRank !== 6;
          const reached = completed || current;
          const dt = reached ? formatStepDateTime(timestamps[step.rank]) : null;

          const circleCls = completed
            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
            : current
              ? step.isProd
                ? 'bg-orange-500 text-white border-orange-500 ring-4 ring-orange-100 dark:ring-orange-950/80 shadow-xs'
                : step.rank === 4
                  ? 'bg-cyan-600 text-white border-cyan-600 ring-4 ring-cyan-100 dark:ring-cyan-950/80 shadow-xs'
                  : 'bg-[#2F588C] text-white border-[#2F588C] ring-4 ring-sky-100 dark:ring-sky-950/80 shadow-xs'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700';

          const lineCls =
            stageRank > step.rank
              ? 'bg-emerald-500'
              : stageRank === step.rank
                ? step.isProd
                  ? 'bg-gradient-to-r from-orange-400 to-slate-200 dark:to-slate-800'
                  : step.rank === 4
                    ? 'bg-gradient-to-r from-cyan-500 to-slate-200 dark:to-slate-800'
                    : 'bg-gradient-to-r from-[#2F588C] to-slate-200 dark:to-slate-800'
                : 'bg-slate-200 dark:bg-slate-800';

          return (
            <div key={step.rank} className="flex-1 flex flex-col items-center relative px-1">
              {idx < steps.length - 1 && (
                <div className={`h-0.5 w-full absolute top-3.5 left-1/2 -z-0 ${lineCls}`} />
              )}
              <div
                className={`w-7 h-7 rounded-full border flex items-center justify-center z-10 transition-all ${circleCls}`}
                title={step.label}
              >
                <Icon className="w-3.5 h-3.5" />
              </div>
              <span
                className={`text-[10px] font-bold mt-1.5 text-center leading-tight ${
                  reached
                    ? current && step.isProd
                      ? 'text-orange-600 dark:text-orange-400'
                      : current && step.rank === 4
                        ? 'text-cyan-700 dark:text-cyan-300'
                        : 'text-[#0F1E33] dark:text-white'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {step.label}
              </span>
              {step.subNote && (
                <div className="mt-0.5 px-1.5 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200 dark:border-cyan-800 text-[8.5px] font-mono font-bold text-cyan-700 dark:text-cyan-300">
                  {step.subNote}
                </div>
              )}
              {dt ? (
                <div className="mt-0.5 text-center leading-tight font-mono">
                  <div className="text-[9px] font-semibold text-slate-600 dark:text-slate-300">
                    {dt.date}
                  </div>
                  <div className="text-[8.5px] text-slate-500 dark:text-slate-400">
                    {dt.time}
                  </div>
                </div>
              ) : (
                <div className="mt-0.5 text-[8.5px] font-medium text-slate-300 dark:text-slate-600">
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
