const STYLES = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  red: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20',
  blue: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  slate: 'bg-slate-100 text-slate-700 ring-slate-500/20',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
};

export function Badge({ children, tone = 'slate', className = '' }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
        STYLES[tone] || STYLES.slate
      } ${className}`}
    >
      {children}
    </span>
  );
}

export function statusTone(status) {
  switch (String(status || '').toUpperCase()) {
    case 'ACTIVE':
    case 'PAID':
      return 'green';
    case 'SUSPENDED':
    case 'INACTIVE':
    case 'VOID':
      return 'red';
    case 'MAINTENANCE':
    case 'PARTIAL':
    case 'SCHEDULED':
      return 'amber';
    case 'UNPAID':
      return 'blue';
    default:
      return 'slate';
  }
}
