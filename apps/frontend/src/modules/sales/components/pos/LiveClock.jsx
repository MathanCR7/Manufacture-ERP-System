import React, { useState, useEffect } from 'react';
import { Clock } from 'lucide-react';

/**
 * LiveClock - High-legibility live clock with date and shift duration (Tailwind CSS)
 * @param {Object} props
 * @param {string|Date} [props.shiftStart] - ISO date string of shift initiation
 */
export const LiveClock = React.memo(function LiveClock({ shiftStart = null }) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timerId = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(timerId);
  }, []);

  // Format Time (HH:MM:SS)
  const timeString = now.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  // Format Date (e.g. "Thu, 08 Oct 2026")
  const dateString = now.toLocaleDateString('en-GB', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });

  // Calculate elapsed shift duration if shiftStart is available
  let shiftElapsed = null;
  if (shiftStart) {
    const startMs = new Date(shiftStart).getTime();
    const currentMs = now.getTime();
    if (!isNaN(startMs) && currentMs >= startMs) {
      const diffSecs = Math.floor((currentMs - startMs) / 1000);
      const hours = Math.floor(diffSecs / 3600);
      const minutes = Math.floor((diffSecs % 3600) / 60);
      shiftElapsed = `${hours}h ${minutes}m`;
    }
  }

  return (
    <div className="flex flex-col items-end text-right leading-[1.1]">
      <div className="flex items-center gap-1.5">
        <Clock className="w-[13px] h-[13px] text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
        <time
          className="text-base md:text-[1.15rem] font-extrabold font-mono text-slate-900 dark:text-slate-50 tracking-tight"
          dateTime={now.toISOString()}
          aria-live="off"
        >
          {timeString}
        </time>
      </div>
      <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
        <span className="font-semibold whitespace-nowrap">{dateString}</span>
        {shiftElapsed && (
          <span
            className="font-bold text-indigo-600 dark:text-indigo-400 bg-slate-50 dark:bg-[#111a33] px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-800 whitespace-nowrap"
            title="Current shift duration"
          >
            Shift: {shiftElapsed}
          </span>
        )}
      </div>
    </div>
  );
});

export default LiveClock;
