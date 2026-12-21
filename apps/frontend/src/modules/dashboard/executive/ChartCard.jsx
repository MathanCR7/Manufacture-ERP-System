import { Download, ExternalLink, Info } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

const STATUS_STYLES = {
  available: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800',
  partial: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800',
  empty: 'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  missing: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800',
};

export default function ChartCard({
  title,
  units,
  status,
  note,
  notFilteredBy = [],
  loading = false,
  empty = false,
  emptyText = 'No data yet',
  onExportCsv,
  onDrillDown,
  children,
  className = '',
}) {
  return (
    <Card className={`bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs min-w-0 overflow-hidden ${className}`}>
      <CardHeader className="p-3 sm:p-6 pb-2 sm:pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <CardTitle className="text-[13px] sm:text-sm font-bold text-slate-900 dark:text-slate-100 leading-snug lg:truncate">
              {title}
            </CardTitle>
            {units && (
              <CardDescription className="text-[10.5px] sm:text-[11px] text-slate-500 dark:text-slate-400">
                {units}
              </CardDescription>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {status && (
              <span className={`text-[9.5px] font-semibold uppercase px-1.5 py-0.5 rounded border ${STATUS_STYLES[status] || STATUS_STYLES.empty}`}>
                {status}
              </span>
            )}
            {notFilteredBy?.length > 0 && (
              <span
                title={`Not filtered by: ${notFilteredBy.join(', ')}`}
                className="inline-flex items-center gap-1 text-[9.5px] font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 border border-slate-200 dark:border-slate-700"
              >
                <Info className="w-2.5 h-2.5" />
                Not filtered by this
              </span>
            )}
            {onExportCsv && (
              <button
                type="button"
                onClick={onExportCsv}
                title="Export CSV"
                className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
              </button>
            )}
            {onDrillDown && (
              <button
                type="button"
                onClick={onDrillDown}
                title="Open details"
                className="p-1 rounded border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#0A6ED1] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        {note && (
          <p className="text-[10.5px] text-amber-700 dark:text-amber-300 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-900/50 rounded px-2 py-1 mt-1">
            {note}
          </p>
        )}
      </CardHeader>
      <CardContent className="p-3 sm:p-6 pt-2 sm:pt-2">
        {loading ? (
          <div className="space-y-2 py-6">
            <Skeleton className="h-40 w-full rounded-lg" />
          </div>
        ) : empty ? (
          <div className="h-[220px] flex flex-col items-center justify-center text-center px-4 rounded-lg border border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-950/40">
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{emptyText}</span>
          </div>
        ) : (
          children
        )}
      </CardContent>
    </Card>
  );
}
