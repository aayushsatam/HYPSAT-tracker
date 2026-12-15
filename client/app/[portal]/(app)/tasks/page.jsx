'use client';

import { useState } from 'react';
import {
  AlarmClock,
  CircleCheck,
  ListTodo,
  PartyPopper,
  SquareCheckBig,
} from 'lucide-react';
import { InfoTip } from '@/components/info-tip';
import { TaskRow, isOverdue } from '@/components/task-row';
import { Loading } from '@/components/shared';
import { useWorkspace } from '@/lib/workspace';
import { cn } from '@/lib/utils';

export default function MyTasks() {
  const { tasks, extrasReady } = useWorkspace();
  const [chosen, setChosen] = useState(null);
  if (!extrasReady) return <Loading />;
  // A finished project's tasks can no longer change.
  const live = tasks.filter((t) => t.project.status !== 'completed');
  const open = live.filter((t) => t.status !== 'done');
  const groups = [
    ['overdue', 'Overdue', open.filter(isOverdue), AlarmClock],
    ['todo', 'To do', open.filter((t) => !isOverdue(t)), ListTodo],
    ['done', 'Done', live.filter((t) => t.status === 'done'), CircleCheck],
  ];
  // Open on what is late, else on what is still to do.
  const filter = chosen ?? (groups[0][2].length ? 'overdue' : 'todo');
  const shown = groups.find(([key]) => key === filter)[2];

  return (
    <>
      <div className="flex items-center gap-4">
        <span className="grid size-14 place-items-center rounded-2xl bg-primary text-primary-foreground shadow-lg shadow-primary/30">
          <SquareCheckBig className="size-7" />
        </span>
        <div>
          <h1 className="font-heading flex items-center gap-2 text-4xl leading-none font-extrabold tracking-tight">
            Project tasks
            <InfoTip>
              Work assigned to you in all projects. Change the status as you go.
            </InfoTip>
          </h1>
          <span className="mt-2 block h-1 w-10 rounded-full bg-primary" />
        </div>
      </div>

      <div className="grid grid-cols-3 gap-4">
        {groups.map(([key, label, group, Icon]) => (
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
                key === 'overdue' && group.length > 0 && 'text-brand-6',
              )}
            >
              {group.length}
            </span>
          </button>
        ))}
      </div>

      {shown.length === 0 && (
        <p className="flex items-center justify-center gap-3 rounded-2xl border border-dashed border-edge bg-surface-2/60 p-10 text-base text-brand-6">
          <PartyPopper className="size-6 text-brand-5" />
          {live.length === 0 ? 'No project tasks yet.' : 'Nothing here.'}
        </p>
      )}
      <div className="space-y-3">
        {shown.map((task) => (
          <TaskRow
            key={task._id}
            task={task}
            projectId={task.project._id}
            detail={`# ${task.project.title}`}
            canEdit
          />
        ))}
      </div>
    </>
  );
}
