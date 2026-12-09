import { ArrowUpDown, ArrowUp, ArrowDown, Search, X } from 'lucide-react';

export function SortableTh({
  label,
  sortKey,
  sortState,
  onSort,
  defaultDir = 'asc',
  align = 'left',
  className = '',
}) {
  const isActive = sortState?.key === sortKey;
  const Icon = !isActive ? ArrowUpDown : sortState.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      onClick={() => onSort(sortKey, defaultDir)}
      className={`py-1.5 px-2 select-none cursor-pointer transition-colors group whitespace-nowrap ${
        isActive
          ? 'text-indigo-700 dark:text-indigo-300 bg-indigo-50/70 dark:bg-indigo-950/60'
          : 'hover:text-indigo-600 dark:hover:text-indigo-300 hover:bg-slate-100/80 dark:hover:bg-slate-900'
      } ${align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'} ${className}`}
      title={`Sort by ${label}`}
    >
      <span className={`inline-flex items-center gap-1 ${align === 'right' ? 'flex-row-reverse' : ''}`}>
        <span>{label}</span>
        <Icon
          className={`w-2.5 h-2.5 shrink-0 transition-opacity ${
            isActive ? 'opacity-100 text-indigo-600 dark:text-indigo-400' : 'opacity-35 group-hover:opacity-80'
          }`}
        />
      </span>
    </th>
  );
}

export function PanelSearchInput({
  value,
  onChange,
  placeholder = 'Search...',
  accentClass = 'focus-within:border-indigo-400',
  className = 'w-36 sm:w-44',
}) {
  return (
    <div
      className={`flex items-center gap-1 bg-white/95 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md px-2 py-0.5 text-[10px] transition-colors shadow-2xs ${accentClass} ${className}`}
    >
      <Search className="w-2.5 h-2.5 text-slate-400 shrink-0" />
      <input
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full bg-transparent outline-none text-slate-800 dark:text-slate-100 placeholder:text-slate-400 text-[10px]"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange('')}
          className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
          title="Clear filter"
        >
          <X className="w-2.5 h-2.5" />
        </button>
      )}
    </div>
  );
}
