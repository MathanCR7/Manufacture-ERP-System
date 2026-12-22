import { ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';
import SearchableSelect from '@/components/ui/SearchableSelect';

const DEFAULT_OPTIONS = [
  { value: 'recent', label: 'Most Recent' },
  { value: 'oldest', label: 'Oldest' },
  { value: 'price_desc', label: 'Amount: High to Low' },
  { value: 'price_asc', label: 'Amount: Low to High' },
];

export function SortSelect({ value, onChange, options = DEFAULT_OPTIONS, className = '' }) {
  const opts = options && options.length > 0 ? options : DEFAULT_OPTIONS;
  return (
    <div className={cn("relative flex items-center w-full sm:w-auto", className)}>
      <span className="absolute left-3 top-1/2 -translate-y-1/2 flex items-center pointer-events-none text-slate-400 dark:text-slate-500 z-10">
        <ArrowUpDown className="w-3.5 h-3.5" />
      </span>
      <SearchableSelect
        value={value}
        onChange={(e) => onChange(e.target.value)}
        searchPlaceholder="Search sort option..."
        className="h-9 w-full sm:w-48 pl-9 pr-2.5 text-xs font-semibold border border-slate-200 dark:border-slate-800 rounded-xl bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-300 focus:outline-none focus:ring-2 focus:ring-blue-500/20 cursor-pointer transition-all"
      >
        {opts.map((opt) => (
          <option key={opt.value} value={opt.value} className="bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300">
            {opt.label}
          </option>
        ))}
      </SearchableSelect>
    </div>
  );
}
