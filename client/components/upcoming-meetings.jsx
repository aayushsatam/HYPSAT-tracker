'use client';

import { useEffect, useState } from 'react';
import { CalendarClock, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { formatDateTime } from '@/lib/labels';
import { useWorkspace } from '@/lib/workspace';
import { cn } from '@/lib/utils';

const EARLY_MS = 5 * 60 * 1000; // Join opens a little before the start
const LASTS_MS = 60 * 60 * 1000;

/**
 * This team's coming meetings: those where everyone invited is on the project.
 * Join appears only while a meeting is on.
 */
export function UpcomingMeetings({ members }) {
  const { meetings } = useWorkspace();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const team = new Set(members.map((m) => String(m.userId)));
  const coming = meetings.filter(
    (m) =>
      m.status === 'active' &&
      m.nextAt &&
      [m.organiserId, ...m.attendees.map((a) => a.id)].every((id) =>
        team.has(String(id)),
      ),
  );

  return (
    <section className="space-y-3">
      <h2 className="text-lg font-bold">Upcoming meetings</h2>
      {coming.length === 0 && (
        <p className="rounded-2xl border border-dashed border-edge p-8 text-center text-brand-6">
          No upcoming meetings.
        </p>
      )}
      {coming.map((m) => {
        const start = new Date(m.nextAt).getTime();
        const on = now >= start - EARLY_MS && now < start + LASTS_MS;
        return (
          <div
            key={m._id}
            className={cn(
              'flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-surface p-4',
              on && 'border-brand-4/60 shadow-lg shadow-primary/20',
            )}
          >
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground">
              <CalendarClock className="size-6" />
            </span>
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-base">{m.title}</strong>
              <span className="text-sm text-brand-6">{formatDateTime(m.nextAt)}</span>
            </span>
            {on && m.link && (
              <Button asChild size="lg">
                <a href={m.link} target="_blank" rel="noopener noreferrer">
                  <Video /> Join meeting
                </a>
              </Button>
            )}
          </div>
        );
      })}
    </section>
  );
}
