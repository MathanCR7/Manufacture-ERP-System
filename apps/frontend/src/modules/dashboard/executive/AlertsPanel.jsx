import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertOctagon, AlertTriangle, ChevronDown, ChevronUp, Info } from 'lucide-react';

const SEVERITY_META = {
  CRITICAL: {
    icon: AlertOctagon,
    badge: 'bg-rose-100 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800',
    row: 'hover:bg-rose-50/70 dark:hover:bg-rose-950/20',
  },
  WARNING: {
    icon: AlertTriangle,
    badge: 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800',
    row: 'hover:bg-amber-50/70 dark:hover:bg-amber-950/20',
  },
  INFO: {
    icon: Info,
    badge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-800',
    row: 'hover:bg-slate-50 dark:hover:bg-slate-800/40',
  },
};

export default function AlertsPanel({ alerts = [], counts = {}, onSelectTab }) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? alerts : alerts.slice(0, 6);

  return (
    <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 shadow-xs overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2 sm:py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40">
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-800 dark:text-slate-100">
            Alerts & Approvals
          </span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300">
            {counts.critical || 0} Critical
          </span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
            {counts.warning || 0} Warning
          </span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
            {counts.info || 0} Info
          </span>
        </div>
        {alerts.length > 6 && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0A6ED1] hover:underline cursor-pointer"
          >
            {expanded ? <>Show less <ChevronUp className="w-3.5 h-3.5" /></> : <>Show all ({alerts.length}) <ChevronDown className="w-3.5 h-3.5" /></>}
          </button>
        )}
      </div>

      {counts.rmNoAlertLevel > 0 && (
        <div className="px-3 sm:px-4 py-1.5 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-100 dark:border-amber-900/50 text-[11px] text-amber-800 dark:text-amber-200 flex items-center gap-2">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span>
            <strong>{counts.rmNoAlertLevel}</strong> raw materials have no reorder/alert level configured — low-stock alerts may be incomplete.
          </span>
        </div>
      )}

      {alerts.length === 0 ? (
        <div className="px-4 py-5 text-xs text-slate-400 text-center">No active alerts.</div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 divide-y md:divide-y-0 md:gap-px bg-slate-100 dark:bg-slate-800">
          {shown.map((a) => {
            const meta = SEVERITY_META[a.severity] || SEVERITY_META.INFO;
            const Icon = meta.icon;
            return (
              <button
                key={a.key}
                type="button"
                onClick={() => (a.targetTab ? onSelectTab?.(a.targetTab) : a.route && navigate(a.route))}
                className={`bg-white dark:bg-slate-900 px-3.5 py-2.5 flex items-start gap-2.5 text-left transition cursor-pointer ${meta.row}`}
              >
                <span className={`mt-0.5 p-1 rounded border shrink-0 ${meta.badge}`}>
                  <Icon className="w-3.5 h-3.5" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-slate-800 dark:text-slate-100 leading-snug">{a.title}</div>
                  {a.note && <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">{a.note}</div>}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
