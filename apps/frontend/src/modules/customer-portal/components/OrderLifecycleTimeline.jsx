import {
  ShoppingBag,
  CheckCircle2,
  Factory,
  Package,
  Truck,
  ShieldCheck
} from 'lucide-react';
import { getOrderStageRank } from '../constants/portalConstants';

/**
 * Reusable 5-stage order progress timeline.
 * Use variant="full" (icon stepper), variant="bar" (clean sleek horizontal bar matching expanded card),
 * or variant="compact" inside the Dashboard.
 */
export default function OrderLifecycleTimeline({ order, variant = 'full' }) {
  if (!order) return null;
  const s = order.status;
  if (s === 'QUOTATION_REJECTED' || s === 'CANCELLED') return null;

  const isOnProd = s === 'ON_PRODUCTION';
  const stageRank = getOrderStageRank(s);

  if (variant === 'bar') {
    const pct = Math.min(100, Math.round((stageRank / 5) * 100));
    const barSteps = [
      { rank: 1, label: 'Order Placed' },
      { rank: 2, label: 'Order Received' },
      { rank: 3, label: isOnProd ? 'On Production' : 'Waiting Dispatch' },
      { rank: 4, label: 'Out for Delivery' },
      { rank: 5, label: 'Delivered' }
    ];
    const barColor =
      stageRank === 5
        ? 'bg-emerald-600 dark:bg-emerald-400'
        : isOnProd
          ? 'bg-orange-500 dark:bg-orange-400'
          : 'bg-[#2F588C] dark:bg-sky-400';

    return (
      <div className="space-y-2 overflow-x-auto">
        <div className="min-w-[380px] space-y-2">
          <div className="w-full h-1 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${barColor}`}
              style={{ width: `${pct}%` }}
            />
          </div>
          <div className="grid grid-cols-5 gap-1 text-center">
            {barSteps.map((step) => {
              const reached = stageRank >= step.rank;
              const isCurrentProd = isOnProd && step.rank === 3 && stageRank === 3;
              return (
                <span
                  key={step.rank}
                  className={`text-[10.5px] sm:text-[11px] leading-tight truncate ${
                    isCurrentProd
                      ? 'font-extrabold text-orange-600 dark:text-orange-400'
                      : reached
                        ? 'font-extrabold text-[#1E3A5F] dark:text-sky-300'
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
      </div>
    );
  }

  if (variant === 'compact') {
    const pct = Math.min(100, Math.round((stageRank / 5) * 100));
    const steps = [
      { rank: 1, label: 'Order placed' },
      { rank: 2, label: 'Order received' },
      { rank: 3, label: isOnProd ? 'On production' : 'Waiting dispatch' },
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
            const active = stageRank >= step.rank;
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

  return (
    <div className="pt-1.5 pb-1 overflow-x-auto">
      <div className="flex items-start justify-between min-w-[380px] gap-1 relative">
        {steps.map((step, idx) => {
          const Icon = step.icon;
          const completed = stageRank > step.rank || (stageRank === 5 && step.rank === 5);
          const current = stageRank === step.rank && stageRank !== 5;
          const circleCls = completed
            ? 'bg-emerald-600 text-white border-emerald-600'
            : current
              ? step.isProd
                ? 'bg-orange-500 text-white border-orange-500 ring-2 ring-orange-200 dark:ring-orange-900'
                : 'bg-[#2F588C] text-white border-[#2F588C] ring-2 ring-sky-200 dark:ring-sky-900'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-400 border-slate-200 dark:border-slate-700';

          const lineCls =
            stageRank > step.rank ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-slate-800';

          return (
            <div key={step.rank} className="flex-1 flex flex-col items-center relative">
              {idx < steps.length - 1 && (
                <div className={`h-0.5 w-full absolute top-3.5 left-1/2 -z-0 ${lineCls}`} />
              )}
              <div
                className={`w-7 h-7 rounded-full border flex items-center justify-center z-10 transition-all ${circleCls}`}
              >
                <Icon className="w-3.5 h-3.5" />
              </div>
              <span
                className={`text-[9px] font-bold mt-1 text-center leading-tight ${
                  completed || current
                    ? 'text-slate-900 dark:text-white'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {step.label}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
