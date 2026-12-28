const STYLES = {
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/30',
  red: 'bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-400/30',
  amber: 'bg-amber-50 text-amber-800 ring-amber-600/20 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/30',
  blue: 'bg-blue-50 text-blue-700 ring-blue-600/20 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/30',
  slate: 'bg-slate-100 text-slate-700 ring-slate-500/20 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600/40',
  indigo: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-400/30',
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

export function billingMethodLabel(method) {
  switch (method) {
    case 'PER_ERP':
      return 'User-wise (Per ERP)';
    case 'ROLE_WISE':
      return 'Role-wise';
    case 'COMPANY_WISE':
      return 'Company-wise (Flat Fee)';
    default:
      return 'User-wise (Global)';
  }
}
