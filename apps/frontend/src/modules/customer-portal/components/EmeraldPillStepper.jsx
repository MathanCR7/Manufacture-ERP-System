import { motion } from 'framer-motion';
import { Minus, Plus } from 'lucide-react';

/**
 * Compact Forest-Emerald pill quantity stepper used across
 * Grid cards, List rows, mobile rows, and the Cart panel.
 * Sized precisely with border + p-0.5 + button circle (26px sm / 30px md) so labels never clip.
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
      className={`inline-flex items-center justify-between bg-[#064635] dark:bg-[#05382A] border border-[#0B5D47] dark:border-emerald-500/40 rounded-full shadow-xs select-none ${
        isSm ? 'p-0.5 gap-0.5 min-w-[78px]' : 'p-0.5 gap-1 min-w-[98px]'
      }`}
    >
      <motion.button
        whileTap={{ scale: 0.86 }}
        type="button"
        onClick={onDecrement}
        className={`flex items-center justify-center rounded-full bg-[#DCFCE7] hover:bg-[#BBF7D0] text-[#064635] cursor-pointer transition-colors shrink-0 ${
          isSm ? 'w-5 h-5' : 'w-6 h-6'
        }`}
        aria-label="Decrease quantity"
      >
        <Minus className={isSm ? 'w-2.5 h-2.5 stroke-[2.5]' : 'w-3 h-3 stroke-[2.5]'} />
      </motion.button>

      <div className="flex flex-col items-center justify-center leading-none min-w-[24px] px-0.5">
        <input
          type="number"
          min="0"
          value={value}
          onChange={(e) => {
            const parsed = parseInt(e.target.value, 10);
            onChange(Number.isNaN(parsed) ? 0 : Math.max(0, parsed));
          }}
          className={`text-center font-mono font-black text-white bg-transparent outline-none leading-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none ${
            isSm ? 'w-6 text-[10px]' : 'w-7 text-[11px]'
          }`}
        />
        <span
          className={`font-semibold text-emerald-100/90 uppercase tracking-tight leading-none ${
            isSm ? 'text-[7px] mt-px' : 'text-[7.5px] mt-0.5'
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
          isSm ? 'w-5 h-5' : 'w-6 h-6'
        }`}
        aria-label="Increase quantity"
      >
        <Plus className={isSm ? 'w-2.5 h-2.5 stroke-[2.5]' : 'w-3 h-3 stroke-[2.5]'} />
      </motion.button>
    </div>
  );
}
