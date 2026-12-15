import React from 'react';
import { Utensils, ShoppingBag, Truck } from 'lucide-react';

/**
 * OrderTypeSelector - Accessible Segmented Control for POS Order Fulfillment Modes (Tailwind CSS)
 * @param {Object} props
 * @param {("dine-in"|"takeaway"|"delivery")} [props.value="takeaway"]
 * @param {Function} [props.onChange]
 * @param {boolean} [props.disabled=false]
 */
export const OrderTypeSelector = React.memo(function OrderTypeSelector({
  value = 'takeaway',
  onChange,
  disabled = false
}) {
  const options = [
    { id: 'dine-in', label: 'Dine-In', icon: Utensils },
    { id: 'takeaway', label: 'Takeaway', icon: ShoppingBag },
    { id: 'delivery', label: 'Delivery', icon: Truck }
  ];

  return (
    <div
      className="w-full md:w-auto inline-flex flex-wrap md:flex-nowrap items-center bg-slate-50 dark:bg-[#111a33] border border-slate-200 dark:border-slate-800 p-0.5 rounded-[10px]"
      role="group"
      aria-label="Order Fulfillment Type Selector"
    >
      {options.map((opt) => {
        const Icon = opt.icon;
        const isActive = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={disabled}
            aria-pressed={isActive}
            onClick={() => onChange && onChange(opt.id)}
            className={`flex-1 md:flex-initial inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 md:py-1 min-h-[38px] md:min-h-0 text-xs font-bold rounded-[6px] cursor-pointer transition-all whitespace-nowrap focus-visible:outline-2 focus-visible:outline-indigo-500 ${
              isActive
                ? 'bg-indigo-600 dark:bg-indigo-500 text-white shadow-xs'
                : 'bg-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-50 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
});

export default OrderTypeSelector;
