import { motion } from 'framer-motion';
import { Minus, Plus } from 'lucide-react';

/**
 * Reusable Forest-Emerald pill quantity stepper used across
 * Grid cards, List rows, mobile rows, and the Cart panel.
 */
export default function EmeraldPillStepper({
  value,
  unit = 'pcs',
  onDecrement,
  onIncrement,
  onChange,
  size = 'md'
}) {
  const isSm = size === 'sm';
  return (
    <div
      className={`inline-flex items-center justify-between bg-[#064635] dark:bg-[#05382A] border border-[#0B5D47] dark:border-emerald-500/40 rounded-full shadow-sm select-none ${
        isSm ? 'p-0.5 gap-1 h-7.5 min-w-[92px]' : 'p-1 gap-1.5 h-9 min-w-[114px]'
      }`}
    >
      <motion.button
        whileTap={{ scale: 0.86 }}
        type="button"
        onClick={onDecrement}
        className={`flex items-center justify-center rounded-full bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#064635] cursor-pointer transition-colors shrink-0 ${
          isSm ? 'w-6 h-6' : 'w-7 h-7'
        }`}
        aria-label="Decrease quantity"
      >
        <Minus className={isSm ? 'w-3 h-3 stroke-[2.5]' : 'w-3.5 h-3.5 stroke-[2.5]'} />
      </motion.button>

      <div className="flex flex-col items-center justify-center leading-none min-w-[28px] px-0.5">
        <input
          type="number"
          min="0"
          value={value}
          onChange={(e) => {
            const parsed = parseInt(e.target.value, 10);
            onChange(Number.isNaN(parsed) ? 0 : Math.max(0, parsed));
          }}
          className={`text-center font-mono font-black text-white bg-transparent outline-none leading-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
            isSm ? 'w-8 text-[11px]' : 'w-9 text-xs'
          }`}
        />
        <span
          className={`font-semibold text-emerald-100/90 uppercase tracking-tight leading-none mt-0.5 ${
            isSm ? 'text-[7.5px]' : 'text-[8px]'
          }`}
        >
          {unit}
        </span>
      </div>

      <motion.button
        whileTap={{ scale: 0.86 }}
        type="button"
        onClick={onIncrement}
        className={`flex items-center justify-center rounded-full bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#064635] cursor-pointer transition-colors shrink-0 ${
          isSm ? 'w-6 h-6' : 'w-7 h-7'
        }`}
        aria-label="Increase quantity"
      >
        <Plus className={isSm ? 'w-3 h-3 stroke-[2.5]' : 'w-3.5 h-3.5 stroke-[2.5]'} />
      </motion.button>
    </div>
  );
}
