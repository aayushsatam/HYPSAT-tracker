'use client';

import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

/** Today's day, date and time, as one quiet line in the top bar. */
export function Clock({ className }) {
  // Empty until the browser has it, so the server never renders a stale time.
  const [now, setNow] = useState(null);
  useEffect(() => {
    const tick = () => setNow(new Date());
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);
  if (!now) return null;
  const format = (options) => new Intl.DateTimeFormat('en-GB', options).format(now);

  return (
    <time
      dateTime={now.toISOString()}
      className={cn(
        'truncate text-xs text-muted-foreground tabular-nums animate-in duration-700 fade-in',
        className,
      )}
    >
      {format({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
      <span className="max-sm:hidden">
        {' · '}
        {format({
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: true,
        }).toUpperCase()}
      </span>
    </time>
  );
}
