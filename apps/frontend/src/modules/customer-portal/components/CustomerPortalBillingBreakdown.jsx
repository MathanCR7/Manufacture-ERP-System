import { motion } from 'framer-motion';
import { fmtINR, fmtRoundOff, PACKING_GST_RATE } from '../constants/portalConstants';

/**
 * Reusable itemized billing summary matching the HORECA B2B invoice breakdown:
 * - Total Product Amount
 * - Package & Delivery Charges (6% of product amount, 18% IGST)
 * - Total Product & Packing Amount
 * - Integrated GST (IGST X%) per product rate
 * - Integrated GST (IGST 18%) on packing & delivery
 * - Total GST Tax
 * - Round-Off Adjustment
 * - Grand Total
 */
export default function CustomerPortalBillingBreakdown({
  breakdown,
  compact = false,
  showCurrencySuffix = true,
  labelGrandTotal = 'Grand Total',
  animateTotal = false,
  subtitle = null
}) {
  if (!breakdown) return null;

  const productAmount = Number(breakdown.productAmount || 0);
  const packingCharges = Number(breakdown.packingCharges || 0);
  const packingGstRate = Number(breakdown.packingGstRate || PACKING_GST_RATE);
  const packingAndProductAmount = Number(
    breakdown.packingAndProductAmount ?? productAmount + packingCharges
  );
  const productGstBreakdown = Array.isArray(breakdown.productGstBreakdown)
    ? breakdown.productGstBreakdown
    : [];
  const packingGstAmount = Number(breakdown.packingGstAmount || 0);
  const totalGstTax = Number(breakdown.totalGstTax || 0);
  const roundOff = Number(breakdown.roundOff || 0);
  const grandTotal = Number(breakdown.grandTotal || 0);

  const cur = (val) => (showCurrencySuffix ? `${fmtINR(val)} INR` : fmtINR(val));
  const curRound = (val) =>
    showCurrencySuffix ? `${fmtRoundOff(val)} INR` : fmtRoundOff(val);

  const rowCls = compact
    ? 'flex items-center justify-between gap-2 text-[11px] leading-snug'
    : 'flex items-center justify-between gap-3 text-[11.5px] sm:text-xs leading-snug';

  return (
    <div
      className={
        compact
          ? 'space-y-1.5'
          : 'rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 p-3 sm:p-3.5 space-y-1.5'
      }
    >
      {subtitle && (
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 pb-0.5">
          {subtitle}
        </div>
      )}

      <div className={`${rowCls} text-slate-600 dark:text-slate-300`}>
        <span>Total Product Amount:</span>
        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
          {cur(productAmount)}
        </span>
      </div>

      <div className={`${rowCls} text-slate-600 dark:text-slate-300`}>
        <span>
          Package &amp; Delivery Charges ({packingGstRate}% IGST){packingCharges > 0 && breakdown.isAutoSixPercent ? ' • 6%' : ''}:
        </span>
        <span className="font-mono font-semibold text-amber-700 dark:text-amber-300 whitespace-nowrap">
          {cur(packingCharges)}
        </span>
      </div>

      <div className={`${rowCls} pt-1 border-t border-dashed border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 font-bold`}>
        <span>Total Product &amp; Packing Amount:</span>
        <span className="font-mono whitespace-nowrap">{cur(packingAndProductAmount)}</span>
      </div>

      {productGstBreakdown.map((bucket) => (
        <div key={bucket.rate} className={`${rowCls} text-slate-500 dark:text-slate-400`}>
          <span>Integrated GST (IGST {Number(bucket.rate)}%):</span>
          <span className="font-mono whitespace-nowrap">{cur(bucket.amount)}</span>
        </div>
      ))}

      {packingCharges > 0 && (
        <div className={`${rowCls} text-slate-500 dark:text-slate-400`}>
          <span>Integrated GST (IGST {packingGstRate}%):</span>
          <span className="font-mono whitespace-nowrap">{cur(packingGstAmount)}</span>
        </div>
      )}

      <div className={`${rowCls} text-slate-700 dark:text-slate-200 font-semibold`}>
        <span>Total GST Tax:</span>
        <span className="font-mono whitespace-nowrap">{cur(totalGstTax)}</span>
      </div>

      <div className={`${rowCls} text-slate-500 dark:text-slate-400`}>
        <span>Round-Off Adjustment:</span>
        <span className="font-mono whitespace-nowrap">{curRound(roundOff)}</span>
      </div>

      <div className="flex items-baseline justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
        <span className={`${compact ? 'text-[13px]' : 'text-[13.5px]'} font-extrabold text-slate-900 dark:text-white`}>
          {labelGrandTotal}:
        </span>
        {animateTotal ? (
          <motion.span
            key={grandTotal}
            initial={{ scale: 1.05 }}
            animate={{ scale: 1 }}
            transition={{ duration: 0.18 }}
            className={`${compact ? 'text-[18px]' : 'text-[16px] sm:text-[18px]'} font-black font-mono text-[#064635] dark:text-emerald-400 tracking-tight whitespace-nowrap`}
          >
            {cur(grandTotal)}
          </motion.span>
        ) : (
          <span
            className={`${compact ? 'text-[16px]' : 'text-[15px] sm:text-[17px]'} font-black font-mono text-[#064635] dark:text-emerald-400 tracking-tight whitespace-nowrap`}
          >
            {cur(grandTotal)}
          </span>
        )}
      </div>
    </div>
  );
}
