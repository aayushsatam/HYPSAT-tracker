import {
  CalendarClock,
  CalendarDays,
  Check,
  Flag,
  Hourglass,
  Pencil,
  Users,
} from 'lucide-react';
import { formatDateTime, formatDay } from '@/lib/labels';
import { cn } from '@/lib/utils';

/** A small rounded fact with an icon, used in the project header. */
export function InfoPill({ icon: Icon, children, className }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-3 py-1 text-[13px] font-medium text-brand-6 ring-1 ring-line',
        className,
      )}
    >
      <Icon className="size-3.5 text-brand-5" />
      {children}
    </span>
  );
}

const STAGES = [
  { title: 'Write', icon: Pencil },
  { title: 'Weekly work', icon: CalendarClock },
  { title: 'Finished', icon: Flag },
];
const STAGE_OF = { draft: 0, active: 1, completed: 3 };
/** Where the project is: three stages on one line. */
export function Roadmap({ status }) {
  const current = STAGE_OF[status];
  return (
    <div className="flex items-center overflow-x-auto rounded-2xl border border-line bg-surface px-4 py-3.5">
      <ol className="flex flex-1 items-center">
        {STAGES.map(({ title, icon: Icon }, i) => {
          const done = i < current;
          const now = i === current;
          return (
            <li
              key={title}
              aria-current={now ? 'step' : undefined}
              className="flex flex-1 items-center last:flex-none"
            >
              <span className="flex items-center gap-2.5">
                <span
                  className={cn(
                    'grid size-8 shrink-0 place-items-center rounded-full transition-colors duration-500',
                    done && 'bg-ocean-cyan text-primary-foreground',
                    now && 'bg-ocean-cyan/15 text-ice-1 ring-2 ring-ocean-cyan',
                    !done && !now && 'bg-surface-3 text-brand-6',
                  )}
                >
                  {done ? <Check className="size-4" /> : <Icon className="size-4" />}
                </span>
                <span
                  className={cn(
                    'text-sm font-semibold whitespace-nowrap',
                    now ? 'text-foreground' : done ? 'text-brand-6' : 'text-brand-6',
                  )}
                >
                  {title}
                </span>
              </span>
              {i < STAGES.length - 1 && (
                <span className="mx-3 h-px min-w-6 flex-1 bg-hover">
                  <span
                    className={cn(
                      'block h-px bg-ocean-cyan transition-all duration-700',
                      done ? 'w-full' : 'w-0',
                    )}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Fact({ icon: Icon, label, value }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 rounded-full border border-line bg-surface py-1.5 pr-4 pl-1.5 transition-colors duration-300 hover:border-brand-4/50">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-brand-4/15">
        <Icon className="size-4 text-brand-5" />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm text-brand-6">{label}</span>
      <span className="font-heading text-sm font-bold whitespace-nowrap">{value}</span>
    </div>
  );
}

/** Four short facts that answer "how is this project doing?". */
export function Facts({ project, members, meetings, hasMeetings }) {
  const next = meetings.find(
    (m) => m.status === 'scheduled' && new Date(m.scheduledAt) > new Date(),
  );
  const daysLeft = Math.ceil(
    (new Date(`${project.deadline}T23:59:59`) - new Date()) / 86400000,
  );
  const left =
    project.status === 'completed'
      ? 'Finished'
      : daysLeft < 0
        ? `${-daysLeft} day${daysLeft === -1 ? '' : 's'} late`
        : daysLeft === 0
          ? 'Due today'
          : `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`;

  return (
    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <Fact icon={CalendarDays} label="Deadline" value={formatDay(project.deadline)} />
      <Fact icon={Hourglass} label="Time" value={left} />
      <Fact icon={Users} label="Team" value={members.length} />
      <Fact
        icon={CalendarClock}
        label="Next meeting"
        value={
          hasMeetings
            ? next
              ? formatDateTime(next.scheduledAt)
              : 'None'
            : 'After it starts'
        }
      />
    </div>
  );
}
