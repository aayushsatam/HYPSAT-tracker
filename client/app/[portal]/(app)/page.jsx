'use client';

import { useState } from 'react';
import Link from '@/components/link';
import {
  AlarmClock,
  Bell,
  Briefcase,
  CalendarDays,
  ChevronRight,
  CircleCheck,
  Gauge,
  ListTodo,
  Plus,
  Star,
} from 'lucide-react';
import { CountUp } from '@/components/count-up';
import { ErrorNote, Status } from '@/components/shared';
import { TaskSheetButton } from '@/components/task-sheet';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';
import { DIFFICULTY, agreementOf, isLate, myAction, today, workStatus } from '@/lib/work';
import { formatDay } from '@/lib/labels';
import { useWorkspace } from '@/lib/workspace';
import { cn } from '@/lib/utils';

const FILTERS = [
  ['needsYou', 'Needs you', (a) => Boolean(myAction(a)), Bell],
  ['late', 'Late', isLate, AlarmClock],
  ['open', 'All open', (a) => !['completed', 'cancelled'].includes(a.status), ListTodo],
  [
    'finished',
    'Finished',
    (a) => ['completed', 'cancelled'].includes(a.status),
    CircleCheck,
  ],
];

/** Days left (or late) as a short phrase, or null once the work is finished. */
function dueNote(a) {
  const due = agreementOf(a)?.dueDate ?? a.neededBy;
  if (!due || ['completed', 'cancelled'].includes(a.status)) return null;
  const days = Math.round((new Date(due) - new Date(today())) / 86400000);
  if (days < 0) return { text: `${-days} day${days === -1 ? '' : 's'} late`, late: true };
  if (days === 0) return { text: 'Due today', late: true };
  return { text: `${days} day${days === 1 ? '' : 's'} left`, late: false };
}

const Chip = ({ icon: Icon, children }) => (
  <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-4/10 px-2.5 py-1 text-xs font-medium text-brand-6">
    <Icon className="size-3.5 text-brand-5" />
    {children}
  </span>
);

function WorkCard({ a }) {
  const action = myAction(a);
  const person =
    a.myRole === 'employee'
      ? a.bossName
      : a.myRole === 'boss'
        ? a.employeeName
        : a.employeeName;
  const verb = a.myRole === 'employee' ? 'From' : a.myRole === 'boss' ? 'For' : 'For';
  const note = dueNote(a);
  const due = agreementOf(a)?.dueDate ?? a.neededBy;
  return (
    <Link
      href={`/work/${a._id}`}
      className={cn(
        'group flex items-center gap-4 rounded-2xl border border-line bg-surface p-4 pr-5 shadow-black/15 transition hover:-translate-y-0.5 hover:border-brand-4/50 hover:shadow-lg',
        a.overdue && 'border-brand-6/50',
      )}
    >
      <span className="grid size-12 shrink-0 place-items-center rounded-full bg-primary text-lg font-bold text-primary-foreground">
        {person?.[0]?.toUpperCase()}
      </span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-base font-semibold">{a.title}</p>
        <Status {...workStatus(a)} />
        <Chip icon={CircleCheck}>
          {verb} {person}
        </Chip>
        <Chip icon={Gauge}>{DIFFICULTY[a.difficulty]}</Chip>
        {due && <Chip icon={CalendarDays}>{formatDay(due)}</Chip>}
        {a.points && <Chip icon={Star}>{a.points.total} points</Chip>}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        {note && (
          <span
            className={cn(
              'text-sm font-semibold',
              note.late ? 'text-brand-6' : 'text-brand-5',
            )}
          >
            {note.text}
          </span>
        )}
        {action && (
          <span className="rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground">
            {action}
          </span>
        )}
      </div>
      <ChevronRight className="size-5 shrink-0 text-brand-6 transition-transform group-hover:translate-x-1" />
    </Link>
  );
}

export default function Work() {
  const { user } = useAuth();
  const { assignments, error } = useWorkspace();
  const [chosen, setChosen] = useState(null);
  const count = (test) => assignments.filter(test).length;
  // Open on what needs action, or on all open work when nothing does.
  const filter = chosen ?? (count(FILTERS[0][2]) ? 'needsYou' : 'open');
  const shown = assignments.filter(FILTERS.find(([key]) => key === filter)[2]);
  const canAssign = user.globalRole === 'admin' || user.canAssignWork;

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
            <Briefcase className="size-7" />
          </span>
          <div>
            <h1 className="font-heading text-4xl leading-none font-extrabold tracking-tight">
              Work
            </h1>
            <span className="mt-2 block h-1 w-10 rounded-full bg-primary" />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <TaskSheetButton assignments={assignments} />
          {canAssign && (
            <Button asChild size="lg" className="h-12 px-6 text-base">
              <Link href="/work/new">
                <Plus /> Assign work
              </Link>
            </Button>
          )}
        </div>
      </div>
      <ErrorNote error={error} />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {FILTERS.map(([key, label, test, Icon]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setChosen(key)}
            className={cn(
              'stat-tile flex items-center gap-3 rounded-full border border-line bg-surface py-2 pr-6 pl-2 text-left transition hover:-translate-y-0.5 hover:border-brand-4/50',
              filter === key &&
                'border-ocean-cyan/60 bg-ocean-cyan/[0.1] ring-1 ring-ocean-cyan/40',
            )}
          >
            <span
              className={cn(
                'grid size-9 shrink-0 place-items-center rounded-full',
                filter === key
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-brand-4/15 text-brand-5',
              )}
            >
              <Icon className="size-4.5" />
            </span>
            <span className="flex-1 text-sm font-medium text-brand-6">{label}</span>
            <span
              className={cn(
                'font-heading text-3xl leading-none font-bold',
                key === 'late' && count(test) > 0 && 'text-brand-6',
              )}
            >
              <CountUp value={count(test)} />
            </span>
          </button>
        ))}
      </div>

      <section className="space-y-3">
        {shown.length === 0 && (
          <p className="flex items-center justify-center gap-3 rounded-2xl border border-dashed border-edge bg-surface-2/60 p-10 text-base text-brand-6">
            <CircleCheck className="size-6 text-brand-5" /> Nothing here.
          </p>
        )}
        {shown.map((a) => (
          <WorkCard key={a._id} a={a} />
        ))}
      </section>
    </>
  );
}
