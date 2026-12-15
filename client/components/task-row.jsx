'use client';

import { CalendarDays, Check, Circle } from 'lucide-react';
import { Status, useAction } from '@/components/shared';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { api } from '@/lib/api';
import { TASK_STATUS, formatDay } from '@/lib/labels';
import { cn } from '@/lib/utils';

export const isOverdue = (task) =>
  task.status !== 'done' && task.dueDate < new Date().toLocaleDateString('en-CA');

/** One task: what, who, when, and a status dropdown for those allowed. */
export function TaskRow({ task, projectId, canEdit, detail, onChange }) {
  const action = useAction();
  const move = (status) =>
    action.run(async () => {
      await api(`/projects/${projectId}/actions/${task._id}`, {
        method: 'PATCH',
        body: { status },
      });
      await onChange?.();
    }, 'Task updated');

  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-4 rounded-2xl border border-line bg-surface p-4 transition hover:border-brand-4/50 hover:shadow-md',
        isOverdue(task) && 'border-brand-6/50',
      )}
    >
      <span
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-full',
          task.status === 'done'
            ? 'bg-primary text-primary-foreground'
            : 'bg-brand-4/15 text-brand-5',
        )}
      >
        {task.status === 'done' ? (
          <Check className="size-5" />
        ) : (
          <Circle className="size-5" />
        )}
      </span>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p
          className={cn(
            'text-base font-semibold',
            task.status === 'done' && 'text-muted-foreground line-through',
          )}
        >
          {task.title}
        </p>
        <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-brand-6">
          <span className="rounded-full bg-brand-4/10 px-2.5 py-1">
            {detail ?? task.assigneeId?.name}
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-4/10 px-2.5 py-1">
            <CalendarDays className="size-3.5 text-brand-5" />
            {formatDay(task.dueDate)}
          </span>
          {isOverdue(task) && <Status label="Overdue" tone="bad" />}
          {task.carriedFromMeetingId && task.status !== 'done' && (
            <span className="rounded-full bg-brand-4/10 px-2.5 py-1">Carried over</span>
          )}
        </div>
      </div>
      {canEdit ? (
        <Select value={task.status} disabled={action.busy} onValueChange={move}>
          <SelectTrigger className="w-36" aria-label={`Status of ${task.title}`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(TASK_STATUS).map(([value, label]) => (
              <SelectItem key={value} value={value}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <span className="text-sm">{TASK_STATUS[task.status]}</span>
      )}
    </div>
  );
}
