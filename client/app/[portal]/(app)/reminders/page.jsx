'use client';

import { BellRing, Video } from 'lucide-react';
import { InfoTip } from '@/components/info-tip';
import { Button } from '@/components/ui/button';
import { DEFAULT_REMINDERS, reminderList, roughTime } from '@/lib/meetings';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/lib/workspace';

const clock = (ms) =>
  new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const dayName = (ms) => {
  const d = new Date(ms);
  const today = new Date();
  const tomorrow = new Date(today.getTime() + 86_400_000);
  if (d.toDateString() === today.toDateString()) return 'Today';
  if (d.toDateString() === tomorrow.toDateString()) return 'Tomorrow';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
};

export default function Reminders() {
  const { meetings } = useWorkspace();

  const soon = meetings
    .filter((m) => m.status !== 'cancelled' && m.nextAt)
    .sort((a, b) => new Date(a.nextAt) - new Date(b.nextAt));

  return (
    <>
      <div className="flex items-center gap-4">
        <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
          <BellRing className="size-7" />
        </span>
        <div>
          <h1 className="font-heading flex items-center gap-2 text-4xl leading-none font-extrabold tracking-tight">
            Reminders
            <InfoTip>
              Your upcoming meetings, soonest first. You are reminded on time.
            </InfoTip>
          </h1>
          <span className="mt-2 block h-1 w-10 rounded-full bg-primary" />
        </div>
      </div>

      {soon.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-edge bg-surface-2/60 p-10 text-center text-base text-brand-6">
          No upcoming meetings.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
          {soon.map((m, i) => {
            const at = new Date(m.nextAt).getTime();
            return (
              <li
                key={m._id}
                className={cn(
                  'flex flex-wrap items-center gap-x-6 gap-y-3 p-5',
                  i === 0 && 'bg-primary/5',
                )}
              >
                <div className="w-28 shrink-0">
                  <p className="font-heading text-2xl leading-none font-bold text-primary">
                    {roughTime(at - Date.now())}
                  </p>
                  <p className="mt-1.5 text-sm text-muted-foreground">
                    {dayName(at)}, {clock(at)}
                  </p>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-semibold">{m.title}</p>
                  <p className="mt-0.5 truncate text-sm text-muted-foreground">
                    {m.attendees.map((a) => a.name).join(', ')} · reminders{' '}
                    {reminderList(m.reminderOffsets ?? DEFAULT_REMINDERS)} before
                  </p>
                </div>
                {m.link && (
                  <Button asChild>
                    <a href={m.link} target="_blank" rel="noopener noreferrer">
                      <Video /> Join
                    </a>
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
