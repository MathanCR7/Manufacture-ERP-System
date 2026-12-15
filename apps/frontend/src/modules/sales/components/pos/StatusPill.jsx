import React from 'react';

/**
 * StatusPill - Accessible hardware & connectivity status indicator (Tailwind CSS)
 * @param {Object} props
 * @param {string} props.label - Indicator name (e.g. "Network", "Printer")
 * @param {boolean|string} props.isOk - Whether the status is healthy
 * @param {string} [props.okText="Connected"] - Text when healthy
 * @param {string} [props.errorText="Disconnected"] - Text when failed
 * @param {React.ReactNode} [props.icon] - Leading icon
 * @param {Function} [props.onClick] - Optional click handler for diagnostics
 * @param {string} [props.tooltip] - Optional tooltip text
 */
export const StatusPill = React.memo(function StatusPill({
  label,
  isOk = true,
  okText = 'Online',
  errorText = 'Offline',
  icon = null,
  onClick = null,
  tooltip = ''
}) {
  const healthy = Boolean(isOk);
  const statusText = healthy ? okText : errorText;
  const isClickable = typeof onClick === 'function';

  const content = (
    <>
      <span
        className="flex items-center text-slate-400 dark:text-slate-500 [&_svg]:w-[13px] [&_svg]:h-[13px] shrink-0"
        aria-hidden="true"
      >
        {icon}
      </span>
      <span className="relative inline-flex items-center justify-center shrink-0" aria-hidden="true">
        <span
          className={`w-2 h-2 rounded-full ${
            healthy
              ? 'bg-emerald-500 ring-2 ring-emerald-500/20'
              : 'bg-red-500 dark:bg-red-400 ring-2 ring-red-500/20'
          }`}
        />
      </span>
      <span className="leading-none">
        <strong className="font-semibold text-slate-900 dark:text-slate-50">{label}:</strong>{' '}
        <span className={`font-bold ${healthy ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-500 dark:text-red-400'}`}>
          {statusText}
        </span>
      </span>
    </>
  );

  const className = `inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-0.5 sm:py-1 bg-slate-50 dark:bg-[#111a33] border border-slate-200 dark:border-slate-800 rounded-full text-[10.5px] sm:text-[11.5px] text-slate-500 dark:text-slate-400 whitespace-nowrap transition-all ${
    isClickable
      ? 'cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800 hover:border-slate-300 dark:hover:border-slate-700 focus-visible:outline-2 focus-visible:outline-indigo-500'
      : ''
  }`;

  const containerProps = {
    className,
    title: tooltip || `${label}: ${statusText}`,
    'aria-label': `${label}: ${statusText}`
  };

  if (isClickable) {
    return (
      <button type="button" onClick={onClick} {...containerProps}>
        {content}
      </button>
    );
  }

  return (
    <div role="status" {...containerProps}>
      {content}
    </div>
  );
});

export default StatusPill;
