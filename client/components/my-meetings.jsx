'use client';

import { CalendarClock, Repeat, Users, Video } from 'lucide-react';
import { InfoTip } from '@/components/info-tip';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useWorkspace } from '@/lib/workspace';

const when = (ms) =>
  new Date(ms).toLocaleString([], {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

function Row({ meeting, past }) {
  const cancelled = meeting.status === 'cancelled';
  const at = meeting.nextAt ?? meeting.startsAt;
  return (
    <li className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5">
      <div className="min-w-0 flex-1">
        <p
          className={cn(
            'truncate text-lg font-semibold',
            (past || cancelled) && 'text-muted-foreground',
            cancelled && 'line-through',
          )}
        >
          {meeting.title}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
          <span className="flex items-center gap-1.5">
            <CalendarClock className="size-4" /> {when(at)}
          </span>
          {meeting.repeat !== 'none' && (
            <span className="flex items-center gap-1.5">
              <Repeat className="size-4" />
              {meeting.repeat === 'daily' ? 'Every day' : 'Every week'}
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <Users className="size-4" /> {meeting.organiserName} with{' '}
            {meeting.attendees.map((a) => a.name).join(', ')}
          </span>
          {cancelled && <span className="font-medium text-destructive">Cancelled</span>}
        </p>
      </div>
      {!past && !cancelled && meeting.link && (
        <Button asChild>
          <a href={meeting.link} target="_blank" rel="noopener noreferrer">
            <Video /> Join
          </a>
        </Button>
      )}
    </li>
  );
}

function Group({ title, items, past }) {
  if (!items.length) return null;
  return (
    <section className="space-y-2">
      <h2 className="px-1 text-sm font-bold tracking-wide text-brand-6 uppercase">
        {title}
      </h2>
      <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {items.map((m) => (
          <Row key={m._id} meeting={m} past={past} />
        ))}
      </ul>
    </section>
  );
}

/** What an employee sees: only the meetings they are invited to. */
export function MyMeetings() {
  const { meetings } = useWorkspace();
  const upcoming = meetings
    .filter((m) => m.status !== 'cancelled' && m.nextAt)
    .sort((a, b) => new Date(a.nextAt) - new Date(b.nextAt));
  const earlier = meetings
    .filter((m) => m.status === 'cancelled' || !m.nextAt)
    .sort((a, b) => new Date(b.startsAt) - new Date(a.startsAt));

  return (
    <>
      <div className="flex items-center gap-4">
        <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
          <CalendarClock className="size-7" />
        </span>
        <div>
          <h1 className="font-heading flex items-center gap-2 text-4xl leading-none font-extrabold tracking-tight">
            Meetings
            <InfoTip>The meetings you are invited to.</InfoTip>
          </h1>
          <span className="mt-2 block h-1 w-10 rounded-full bg-primary" />
        </div>
      </div>

      {meetings.length === 0 && (
        <p className="rounded-2xl border border-dashed border-edge bg-surface-2/60 p-10 text-center text-base text-brand-6">
          You are not invited to any meeting yet.
        </p>
      )}
      <Group title="Upcoming" items={upcoming} />
      <Group title="Earlier" items={earlier} past />
    </>
  );
}
